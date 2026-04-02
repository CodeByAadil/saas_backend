/**
 * controllers/billing.controller.js
 *
 * Stripe webhook handler covers the four key lifecycle events:
 *   checkout.session.completed       → subscription activated
 *   invoice.paid                     → renewal confirmed
 *   customer.subscription.updated    → plan/status change
 *   customer.subscription.deleted    → cancellation / expiry
 */

import Workspace from '../models/Workspace.js';
import { getIO } from '../sockets/index.js';
import { env } from '../config/env.js';
import {
    stripe,
    ensureStripeCustomer,
    createCheckoutSession,
    createPortalSession,
    priceIdToPlan,
} from '../services/stripe.service.js';

// Lazy import to avoid circular model deps
async function getSubscriptionModel() {
    const { default: Subscription } = await import('../models/Subscription.js');
    return Subscription;
}

// ── POST /billing/checkout ────────────────────────────────────────────────────
export async function checkout(req, res, next) {
    try {
        const { workspaceId, priceId } = req.body;
        if (!workspaceId || !priceId) {
            return res.status(400).json({ error: 'workspaceId and priceId are required' });
        }

        const Subscription = await getSubscriptionModel();
        const [workspace, subscription] = await Promise.all([
            Workspace.findById(workspaceId),
            Subscription.findOne({ workspaceId }),
        ]);
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });
        if (!subscription) return res.status(404).json({ error: 'Subscription record not found' });

        const customerId = await ensureStripeCustomer(workspace, subscription);

        const session = await createCheckoutSession({
            customerId,
            workspaceId,
            priceId,
            successUrl: `${env.FRONTEND_URL}/workspace/${workspaceId}/billing?success=true`,
            cancelUrl: `${env.FRONTEND_URL}/workspace/${workspaceId}/billing?canceled=true`,
        });

        return res.json({ url: session.url });
    } catch (err) {
        next(err);
    }
}

// ── POST /billing/portal ──────────────────────────────────────────────────────
export async function portal(req, res, next) {
    try {
        const { workspaceId } = req.body;
        const Subscription = await getSubscriptionModel();
        const subscription = await Subscription.findOne({ workspaceId });

        if (!subscription?.stripeCustomerId || subscription.stripeCustomerId.startsWith('pending_')) {
            return res.status(400).json({ error: 'No active Stripe customer for this workspace' });
        }

        const session = await createPortalSession(
            subscription.stripeCustomerId,
            `${env.FRONTEND_URL}/workspace/${workspaceId}/billing`
        );

        return res.json({ url: session.url });
    } catch (err) {
        next(err);
    }
}

// ── GET /billing/subscription/:workspaceId ────────────────────────────────────
export async function getSubscription(req, res, next) {
    try {
        const Subscription = await getSubscriptionModel();
        const subscription = await Subscription.findOne({ workspaceId: req.workspaceId }).lean();
        if (!subscription) return res.status(404).json({ error: 'Subscription not found' });
        return res.json({ subscription });
    } catch (err) {
        next(err);
    }
}

// ── POST /billing/webhook ─────────────────────────────────────────────────────
// IMPORTANT: registered BEFORE express.json() in app.js — receives raw body.
export async function stripeWebhook(req, res) {
    const sig = req.headers['stripe-signature'];

    let event;
    try {
        // Verify the webhook came from Stripe (not a replay attack)
        event = stripe.webhooks.constructEvent(req.body, sig, env.STRIPE_WEBHOOK_SECRET);
    } catch (err) {
        console.error('[webhook] Signature verification failed:', err.message);
        return res.status(400).json({ error: `Webhook error: ${err.message}` });
    }

    // Acknowledge receipt immediately — process async
    res.json({ received: true });

    try {
        await handleStripeEvent(event);
    } catch (err) {
        // Log but don't re-send 500 (we already responded 200)
        console.error('[webhook] Handler error:', err.message);
    }
}

// ── Stripe event handlers ─────────────────────────────────────────────────────

async function handleStripeEvent(event) {
    const Subscription = await getSubscriptionModel();

    switch (event.type) {
        // ── New subscription created via checkout ──────────────────────────────
        case 'checkout.session.completed': {
            const session = event.data.object;
            if (session.mode !== 'subscription') break;

            const workspaceId = session.metadata?.workspaceId;
            if (!workspaceId) break;

            // Retrieve the full subscription object from Stripe
            const stripeSub = await stripe.subscriptions.retrieve(session.subscription);
            const priceId = stripeSub.items.data[0]?.price?.id;
            const plan = priceIdToPlan(priceId);

            await Subscription.findOneAndUpdate(
                { workspaceId },
                {
                    stripeCustomerId: session.customer,
                    stripeSubId: session.subscription,
                    plan,
                    status: 'active',
                    currentPeriodEnd: new Date(stripeSub.current_period_end * 1000),
                    cancelAtPeriodEnd: false,
                },
                { upsert: true }
            );

            await Workspace.findByIdAndUpdate(workspaceId, { plan });
            notifyWorkspace(workspaceId, 'subscription:updated', { plan, status: 'active' });
            console.log(`[webhook] Workspace ${workspaceId} upgraded to ${plan}`);
            break;
        }

        // ── Successful invoice payment (renewal) ───────────────────────────────
        case 'invoice.paid': {
            const invoice = event.data.object;
            const stripeSub = await stripe.subscriptions.retrieve(invoice.subscription);
            const sub = await Subscription.findOne({ stripeSubId: invoice.subscription });
            if (!sub) break;

            sub.status = 'active';
            sub.currentPeriodEnd = new Date(stripeSub.current_period_end * 1000);
            await sub.save();

            notifyWorkspace(sub.workspaceId, 'subscription:updated', {
                status: 'active',
                currentPeriodEnd: sub.currentPeriodEnd,
            });
            break;
        }

        // ── Subscription changed (upgrade / downgrade / pause) ─────────────────
        case 'customer.subscription.updated': {
            const stripeSub = event.data.object;
            const sub = await Subscription.findOne({ stripeSubId: stripeSub.id });
            if (!sub) break;

            const priceId = stripeSub.items.data[0]?.price?.id;
            const plan = priceIdToPlan(priceId);

            sub.plan = plan;
            sub.status = stripeSub.status;
            sub.currentPeriodEnd = new Date(stripeSub.current_period_end * 1000);
            sub.cancelAtPeriodEnd = stripeSub.cancel_at_period_end;
            await sub.save();

            await Workspace.findByIdAndUpdate(sub.workspaceId, { plan });
            notifyWorkspace(sub.workspaceId, 'subscription:updated', {
                plan, status: sub.status, cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
            });
            break;
        }

        // ── Subscription cancelled or expired ──────────────────────────────────
        case 'customer.subscription.deleted': {
            const stripeSub = event.data.object;
            const sub = await Subscription.findOne({ stripeSubId: stripeSub.id });
            if (!sub) break;

            sub.plan = 'free';
            sub.status = 'canceled';
            sub.stripeSubId = null;
            await sub.save();

            await Workspace.findByIdAndUpdate(sub.workspaceId, { plan: 'free' });
            notifyWorkspace(sub.workspaceId, 'subscription:updated', {
                plan: 'free', status: 'canceled',
            });
            console.log(`[webhook] Workspace ${sub.workspaceId} downgraded to free`);
            break;
        }

        default:
            // Unhandled event type — silently ignore
            break;
    }
}

function notifyWorkspace(workspaceId, event, payload) {
    try {
        getIO().to(`workspace:${workspaceId}`).emit(event, payload);
    } catch {
        // Socket.io might not be initialised in test environments
    }
}