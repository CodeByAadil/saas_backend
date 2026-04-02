/**
 * config/env.js — Environment variable validation with Zod
 *
 * Centralises all env-var access. Throws at startup if anything is missing
 * or malformed so the error is obvious, rather than failing silently later.
 *
 * Usage anywhere in the codebase:
 *   import { env } from './config/env.js';
 *   env.MONGO_URI  // fully typed, validated string
 */

import { z } from 'zod';

const envSchema = z.object({
    // ── Runtime ────────────────────────────────────────────────────────────────
    NODE_ENV: z
        .enum(['development', 'production', 'test'])
        .default('development'),
    PORT: z.coerce.number().default(4000),

    // ── Frontend ───────────────────────────────────────────────────────────────
    FRONTEND_URL: z.string().url(),

    // ── MongoDB ────────────────────────────────────────────────────────────────
    MONGO_URI: z.string().min(1),

    // ── Redis ──────────────────────────────────────────────────────────────────
    REDIS_URL: z.string().min(1),

    // ── JWT ────────────────────────────────────────────────────────────────────
    JWT_ACCESS_SECRET: z.string().min(32),   // enforce a minimum key length
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES: z.string().default('15m'),
    JWT_REFRESH_EXPIRES: z.string().default('30d'),

    // ── Google OAuth ───────────────────────────────────────────────────────────
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    GOOGLE_CALLBACK_URL: z.string().url(),

    // ── AWS S3 ─────────────────────────────────────────────────────────────────
    AWS_REGION: z.string().min(1),
    AWS_ACCESS_KEY_ID: z.string().min(1),
    AWS_SECRET_ACCESS_KEY: z.string().min(1),
    S3_BUCKET_NAME: z.string().min(1),

    // ── Stripe ─────────────────────────────────────────────────────────────────
    STRIPE_SECRET_KEY: z.string().min(1),
    STRIPE_WEBHOOK_SECRET: z.string().min(1),

    // ── AI ─────────────────────────────────────────────────────────────────────
    OPENAI_API_KEY: z.string().optional(),
    ANTHROPIC_API_KEY: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
    console.error('[env] ✗ Invalid environment variables:');
    console.error(parsed.error.flatten().fieldErrors);
    process.exit(1);
}

/** @type {z.infer<typeof envSchema>} */
export const env = parsed.data;