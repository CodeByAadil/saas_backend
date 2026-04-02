/**
 * services/stripe.service.js + routes/billing.routes.js + controllers/billing.controller.js
 * All billing logic in one file for clarity — split into separate files in production.
 */

// ═══════════════════════════════════════════════════════════════════════════════
// services/stripe.service.js
// ═══════════════════════════════════════════════════════════════════════════════

import Stripe from 'stripe';
import { env } from '../config/env.js';

export const stripe = new Stripe(env.STRIPE_SECRET_KEY, {
    apiVersion: '2024-04-10',
    typescript: false,
});

/**
 * Lazily creates (or retrieves) a Stripe Customer for a workspace.
 * Stores the customerId on the Subscription document.
 */
export async function ensureStripeCustomer(workspace, subscription) {
    if (subscription.stripeCustomerId && !subscription.stripeCustomerId.startsWith('pending_')) {
        return subscription.stripeCustomerId;
    }

    const customer = await stripe.customers.create({
        name: workspace.name,
        metadata: { workspaceId: workspace._id.toString() },
    });

    subscription.stripeCustomerId = customer.id;
    await subscription.save();
    return customer.id;
}

/**
 * Creates a Stripe Checkout session for plan upgrade.
 *
 * @param {{ customerId: string, workspaceId: string, priceId: string, successUrl: string, cancelUrl: string }} params
 */
export async function createCheckoutSession({ customerId, workspaceId, priceId, successUrl, cancelUrl }) {
    return stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'subscription',
        line_items: [{ price: priceId, quantity: 1 }],
        success_url: successUrl,
        cancel_url: cancelUrl,
        metadata: { workspaceId },
        // Allow the customer to switch plans via the checkout page
        subscription_data: {
            metadata: { workspaceId },
        },
    });
}

/**
 * Creates a Stripe Billing Portal session so the customer can manage
 * their subscription, update payment methods, and download invoices.
 */
export async function createPortalSession(customerId, returnUrl) {
    return stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
    });
}

/**
 * Maps a Stripe price ID to our internal plan name.
 * Configure your price IDs in env or a config file.
 */
export function priceIdToPlan(priceId) {
    const map = {
        [process.env.STRIPE_PRICE_PRO]: 'pro',
        [process.env.STRIPE_PRICE_ENTERPRISE]: 'enterprise',
    };
    return map[priceId] ?? 'free';
}