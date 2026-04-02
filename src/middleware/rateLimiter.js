/**
 * middleware/rateLimiter.js
 *
 * Two limiters:
 *  - `rateLimiter`     — global API limiter (100 req / 15 min per IP)
 *  - `authRateLimiter` — tighter limit for auth endpoints (10 req / 15 min)
 *
 * In production, use a Redis store (rate-limit-redis) so limits are shared
 * across multiple Node.js instances / Heroku dynos.
 */

import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const IS_PROD = env.NODE_ENV === 'production';

// ── Global API limiter ────────────────────────────────────────────────────────
export const rateLimiter = rateLimit({
    windowMs: 15 * 60 * 1_000,  // 15 minutes
    max: 100,
    standardHeaders: true,              // Return `RateLimit-*` headers
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    message: { error: 'Too many requests — please try again later' },
    // In production wire up a RedisStore here:
    // store: new RedisStore({ sendCommand: (...args) => getRedis().call(...args) }),
});

// ── Tighter limiter for auth endpoints ────────────────────────────────────────
export const authRateLimiter = rateLimit({
    windowMs: 15 * 60 * 1_000,
    max: IS_PROD ? 10 : 100,  // relaxed in dev so you're not blocked
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many auth attempts — please try again in 15 minutes' },
});