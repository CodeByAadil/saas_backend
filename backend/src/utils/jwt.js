/**
 * utils/jwt.js — JWT sign / verify helpers
 *
 * Access token  (15 min)  — carries user id, email, active workspaceId, role.
 * Refresh token (30 days) — carries only sub (userId). Verified against Redis.
 *
 * The separation means:
 *  - Access token is stateless; we never hit the DB on normal API requests.
 *  - Refresh token is statefull (Redis); we CAN revoke it on logout/role change.
 */

import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { env } from '../config/env.js';

// ── Sign ──────────────────────────────────────────────────────────────────────

/**
 * Issues a short-lived access token.
 * @param {{ id: string, email: string, workspaceId?: string, role?: string }} user
 */
export function signAccessToken(user) {
    return jwt.sign(
        {
            sub: user.id,
            email: user.email,
            workspaceId: user.workspaceId ?? null,
            role: user.role ?? null,
        },
        env.JWT_ACCESS_SECRET,
        {
            expiresIn: env.JWT_ACCESS_EXPIRES,   // e.g. '15m'
            issuer: 'projectai-api',
            audience: 'projectai-frontend',
        }
    );
}

/**
 * Issues a long-lived refresh token (opaque-ish — only `sub` in payload).
 * The raw token is stored in Redis as a SHA-256 hash.
 */
export function signRefreshToken(userId) {
    return jwt.sign(
        { sub: userId },
        env.JWT_REFRESH_SECRET,
        {
            expiresIn: env.JWT_REFRESH_EXPIRES,  // e.g. '30d'
            issuer: 'projectai-api',
            audience: 'projectai-frontend',
        }
    );
}

// ── Verify ────────────────────────────────────────────────────────────────────

/**
 * Verifies an access token.
 * @returns {object} decoded payload
 * @throws  {JsonWebTokenError | TokenExpiredError}
 */
export function verifyAccessToken(token) {
    return jwt.verify(token, env.JWT_ACCESS_SECRET, {
        issuer: 'projectai-api',
        audience: 'projectai-frontend',
    });
}

/**
 * Verifies a refresh token (signature + expiry only — Redis check is separate).
 * @returns {object} decoded payload
 */
export function verifyRefreshToken(token) {
    return jwt.verify(token, env.JWT_REFRESH_SECRET, {
        issuer: 'projectai-api',
        audience: 'projectai-frontend',
    });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Derives a stable hash of a raw token for Redis storage.
 * We never store the raw refresh token — only this hash.
 */
export function hashToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Sets the access token as an httpOnly cookie AND returns the token string.
 * Using cookies (alongside Bearer) gives XSS resistance; the Bearer option
 * keeps the API usable from non-browser clients.
 */
export function setTokenCookies(res, accessToken, refreshToken) {
    const isProd = env.NODE_ENV === 'production';
    const cookieOpts = {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? 'strict' : 'lax',
        path: '/',
    };

    res.cookie('access_token', accessToken, {
        ...cookieOpts,
        maxAge: 15 * 60 * 1_000,               // 15 minutes in ms
    });

    res.cookie('refresh_token', refreshToken, {
        ...cookieOpts,
        maxAge: 30 * 24 * 60 * 60 * 1_000,     // 30 days in ms
        path: '/api/auth/refresh',            // restrict to the refresh endpoint
    });
}

/** Clears both auth cookies (call on logout). */
export function clearTokenCookies(res) {
    res.clearCookie('access_token');
    res.clearCookie('refresh_token', { path: '/api/auth/refresh' });
}