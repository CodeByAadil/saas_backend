/**
 * models/Subscription.js
 * 1:1 with Workspace. All updates come from the Stripe webhook handler.
 */

import mongoose, { Schema } from 'mongoose';

const subscriptionSchema = new Schema(
    {
        workspaceId: {
            type: Schema.Types.ObjectId,
            ref: 'Workspace',
            required: true,
            unique: true,
        },
        stripeCustomerId: { type: String, required: true },
        stripeSubId: { type: String, default: null },  // null on free plan

        plan: {
            type: String,
            enum: ['free', 'pro', 'enterprise'],
            default: 'free',
        },
        status: {
            type: String,
            enum: ['active', 'trialing', 'past_due', 'canceled', 'unpaid'],
            default: 'active',
        },

        currentPeriodEnd: { type: Date, default: null },
        cancelAtPeriodEnd: { type: Boolean, default: false },
    },
    { timestamps: true }
);

subscriptionSchema.index({ stripeCustomerId: 1 });
subscriptionSchema.index({ stripeSubId: 1 });

export default mongoose.model('Subscription', subscriptionSchema);