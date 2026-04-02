/**
 * routes/auth.routes.js — Authentication endpoints
 *
 * POST /api/auth/register         — Email + password signup
 * POST /api/auth/login            — Email + password → JWT pair
 * GET  /api/auth/google           — Redirect to Google consent screen
 * GET  /api/auth/google/callback  — OAuth exchange → JWT pair → redirect
 * POST /api/auth/refresh          — Rotate refresh token
 * POST /api/auth/logout           — Revoke refresh token + clear cookies
 * GET  /api/auth/me               — Current user profile (protected)
 */

import { Router } from 'express';
import passport from 'passport';
import bcrypt from 'bcryptjs';

import User from '../models/User.js';
import { env } from '../config/env.js';
import { authenticate } from '../middleware/authenticate.js';
import {
    signAccessToken,
    signRefreshToken,
    verifyRefreshToken,
    hashToken,
    setTokenCookies,
    clearTokenCookies,
} from '../utils/jwt.js';
import {
    storeRefreshToken,
    validateRefreshToken,
    revokeRefreshToken,
} from '../config/redis.js';

const router = Router();

// ── POST /register ────────────────────────────────────────────────────────────
router.post('/register', async (req, res, next) => {
    try {
        const { name, email, password } = req.body;

        if (!name || !email || !password) {
            return res.status(400).json({ error: 'name, email and password are required' });
        }
        if (password.length < 8) {
            return res.status(400).json({ error: 'Password must be at least 8 characters' });
        }

        const existing = await User.findOne({ email: email.toLowerCase() });
        if (existing) {
            return res.status(409).json({ error: 'Email already registered' });
        }

        const passwordHash = await bcrypt.hash(password, 12);
        const user = await User.create({
            name,
            email: email.toLowerCase(),
            passwordHash,
        });

        // Issue tokens — no workspaceId yet (user hasn't created one)
        const accessToken = signAccessToken({ id: user._id.toString(), email: user.email });
        const refreshToken = signRefreshToken(user._id.toString());
        await storeRefreshToken(user._id.toString(), hashToken(refreshToken));
        setTokenCookies(res, accessToken, refreshToken);

        return res.status(201).json({
            user: sanitizeUser(user),
            accessToken,              // also returned in body for non-browser clients
        });
    } catch (err) {
        next(err);
    }
});

// ── POST /login ───────────────────────────────────────────────────────────────
router.post('/login', async (req, res, next) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({ error: 'email and password are required' });
        }

        const user = await User.findOne({ email: email.toLowerCase() }).select('+passwordHash');
        if (!user || !user.passwordHash) {
            // Use the same timing as bcrypt to prevent user enumeration
            await bcrypt.hash('dummy', 12);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const valid = await bcrypt.compare(password, user.passwordHash);
        if (!valid) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Determine the user's primary workspace + role for the token payload
        const { workspaceId, role } = await getPrimaryWorkspace(user._id);

        const accessToken = signAccessToken({
            id: user._id.toString(), email: user.email, workspaceId, role,
        });
        const refreshToken = signRefreshToken(user._id.toString());
        await storeRefreshToken(user._id.toString(), hashToken(refreshToken));
        setTokenCookies(res, accessToken, refreshToken);

        return res.json({ user: sanitizeUser(user), accessToken });
    } catch (err) {
        next(err);
    }
});

// ── GET /google ───────────────────────────────────────────────────────────────
// Kicks off the OAuth2 PKCE flow — Passport handles the redirect.
router.get(
    '/google',
    passport.authenticate('google', {
        session: false,
        scope: ['profile', 'email'],
    })
);

// ── GET /google/callback ──────────────────────────────────────────────────────
router.get(
    '/google/callback',
    passport.authenticate('google', { session: false, failureRedirect: `${env.FRONTEND_URL}/login?error=oauth` }),
    async (req, res, next) => {
        try {
            const user = req.user;   // set by GoogleStrategy in passport.js

            const { workspaceId, role } = await getPrimaryWorkspace(user._id);
            const accessToken = signAccessToken({
                id: user._id.toString(), email: user.email, workspaceId, role,
            });
            const refreshToken = signRefreshToken(user._id.toString());
            await storeRefreshToken(user._id.toString(), hashToken(refreshToken));
            setTokenCookies(res, accessToken, refreshToken);

            // Redirect to dashboard — frontend picks up the httpOnly cookie automatically.
            // Passing the access token as a query param is a fallback for SPA hydration.
            return res.redirect(
                `${env.FRONTEND_URL}/auth/callback?token=${encodeURIComponent(accessToken)}`
            );
        } catch (err) {
            next(err);
        }
    }
);

// ── POST /refresh ─────────────────────────────────────────────────────────────
router.post('/refresh', async (req, res, next) => {
    try {
        // Accept token from httpOnly cookie or request body
        const rawToken = req.cookies?.refresh_token ?? req.body?.refreshToken;

        if (!rawToken) {
            return res.status(401).json({ error: 'Refresh token missing' });
        }

        let payload;
        try {
            payload = verifyRefreshToken(rawToken);
        } catch {
            return res.status(401).json({ error: 'Invalid or expired refresh token' });
        }

        const userId = payload.sub;
        const tokenHash = hashToken(rawToken);
        const isValid = await validateRefreshToken(userId, tokenHash);

        if (!isValid) {
            // Token was revoked (logout / role change)
            clearTokenCookies(res);
            return res.status(401).json({ error: 'Refresh token revoked' });
        }

        // Rotate — revoke old, issue new
        await revokeRefreshToken(userId, tokenHash);

        const user = await User.findById(userId);
        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        const { workspaceId, role } = await getPrimaryWorkspace(user._id);
        const newAccessToken = signAccessToken({ id: userId, email: user.email, workspaceId, role });
        const newRefreshToken = signRefreshToken(userId);
        await storeRefreshToken(userId, hashToken(newRefreshToken));
        setTokenCookies(res, newAccessToken, newRefreshToken);

        return res.json({ accessToken: newAccessToken });
    } catch (err) {
        next(err);
    }
});

// ── POST /logout ──────────────────────────────────────────────────────────────
router.post('/logout', authenticate, async (req, res, next) => {
    try {
        const rawToken = req.cookies?.refresh_token ?? req.body?.refreshToken;
        if (rawToken) {
            try {
                const payload = verifyRefreshToken(rawToken);
                await revokeRefreshToken(payload.sub, hashToken(rawToken));
            } catch {
                // Expired token — nothing to revoke, that's fine
            }
        }
        clearTokenCookies(res);
        return res.json({ message: 'Logged out successfully' });
    } catch (err) {
        next(err);
    }
});

// ── GET /me ───────────────────────────────────────────────────────────────────
router.get('/me', authenticate, async (req, res, next) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ error: 'User not found' });
        return res.json({ user: sanitizeUser(user) });
    } catch (err) {
        next(err);
    }
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Strips sensitive fields before sending to the client.
 */
function sanitizeUser(user) {
    const obj = user.toObject ? user.toObject() : { ...user };
    delete obj.passwordHash;
    delete obj.__v;
    return obj;
}

/**
 * Looks up the user's first WorkspaceMember record to get workspaceId + role.
 * Returns nulls if the user hasn't joined any workspace yet (new signup).
 */
async function getPrimaryWorkspace(userId) {
    // Lazy import to avoid circular deps at module load time
    const { default: WorkspaceMember } = await import('../models/WorkspaceMember.js');
    const membership = await WorkspaceMember.findOne({ userId }).sort({ joinedAt: 1 });
    return {
        workspaceId: membership?.workspaceId?.toString() ?? null,
        role: membership?.role ?? null,
    };
}

export default router;