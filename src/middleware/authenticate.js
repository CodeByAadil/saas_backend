/**
 * middleware/authenticate.js — JWT guard
 *
 * Usage on any protected route:
 *   router.get('/tasks', authenticate, controller.list);
 *
 * On success, attaches `req.user = { id, email, workspaceId, role }`.
 * On failure, returns 401 — never calls next() with an error that leaks
 * token details to the client.
 */

import passport from 'passport';

/**
 * Verifies the JWT (Bearer header or access_token cookie).
 * Passes to next() on success; sends 401 on failure.
 */
export const authenticate = (req, res, next) => {
    passport.authenticate('jwt', { session: false }, (err, user, info) => {
        if (err) {
            console.error('[authenticate] Unexpected error:', err);
            return res.status(500).json({ error: 'Internal server error' });
        }

        if (!user) {
            // `info` is the Passport failure message or a JWT error object
            const message =
                info?.message === 'jwt expired'
                    ? 'Token expired'
                    : 'Authentication required';
            return res.status(401).json({ error: message });
        }

        req.user = user;
        return next();
    })(req, res, next);
};