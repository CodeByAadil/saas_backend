/**
 * config/passport.js — Passport strategy configuration
 *
 * Two strategies:
 *
 *  1. JwtStrategy  — extracts the access token from the `Authorization: Bearer`
 *     header (or falls back to the `access_token` httpOnly cookie).
 *     Used on every protected API route via the `authenticate` middleware.
 *
 *  2. GoogleStrategy — standard OAuth2 PKCE flow.
 *     On success, upserts a User document and issues our own JWT pair
 *     (we do NOT use passport sessions).
 *
 * `configurePassport(passport)` is called once in app.js with the shared
 * passport instance so strategies are registered before any request arrives.
 */

import { Strategy as JwtStrategy, ExtractJwt } from 'passport-jwt';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';

import { env } from './env.js';
import User from '../models/User.js';

// ── JWT extraction: prefer Bearer header, fall back to cookie ─────────────────
const cookieExtractor = (req) => req?.cookies?.access_token ?? null;

const jwtFromRequest = ExtractJwt.fromExtractors([
    ExtractJwt.fromAuthHeaderAsBearerToken(),
    cookieExtractor,
]);

/**
 * Registers both strategies on the provided passport instance.
 * @param {import('passport').PassportStatic} passport
 */
export function configurePassport(passport) {

    // ── Strategy 1: JWT ──────────────────────────────────────────────────────
    passport.use(
        'jwt',
        new JwtStrategy(
            {
                jwtFromRequest,
                secretOrKey: env.JWT_ACCESS_SECRET,
                // Reject tokens that were issued before a global invalidation time
                // (useful for "logout all devices"). Optional — remove if unused.
                passReqToCallback: false,
            },
            async (payload, done) => {
                try {
                    // `payload` is the decoded JWT body (set in utils/jwt.js)
                    // We intentionally do NOT query the DB on every request —
                    // the payload carries everything the middlewares need (id, role, workspaceId).
                    // The `workspaceScope` middleware does the DB lookup only when necessary.
                    if (!payload.sub) {
                        return done(null, false, { message: 'Invalid token payload' });
                    }
                    // Attach the minimal payload as `req.user`
                    return done(null, {
                        id: payload.sub,
                        email: payload.email,
                        workspaceId: payload.workspaceId,  // active workspace
                        role: payload.role,          // role in that workspace
                    });
                } catch (err) {
                    return done(err, false);
                }
            }
        )
    );

    // ── Strategy 2: Google OAuth 2.0 ────────────────────────────────────────
    passport.use(
        'google',
        new GoogleStrategy(
            {
                clientID: env.GOOGLE_CLIENT_ID,
                clientSecret: env.GOOGLE_CLIENT_SECRET,
                callbackURL: env.GOOGLE_CALLBACK_URL,
                // Request minimal scopes — never ask for more than you need.
                scope: ['profile', 'email'],
                // Enable PKCE (proof key for code exchange) for added security.
                pkce: true,
                state: true,
            },
            async (_accessToken, _refreshToken, profile, done) => {
                try {
                    const email = profile.emails?.[0]?.value;
                    const avatarUrl = profile.photos?.[0]?.value;

                    if (!email) {
                        return done(null, false, {
                            message: 'Google account has no email address',
                        });
                    }

                    // ── Upsert: find by googleId OR by email (handles linking) ─────────
                    let user = await User.findOne({
                        $or: [{ googleId: profile.id }, { email }],
                    });

                    if (!user) {
                        // First-time Google sign-in → create account
                        user = await User.create({
                            name: profile.displayName,
                            email,
                            googleId: profile.id,
                            avatarUrl,
                            // passwordHash left undefined — this account is OAuth-only
                        });
                    } else if (!user.googleId) {
                        // Existing email/password account — link Google ID
                        user.googleId = profile.id;
                        user.avatarUrl = user.avatarUrl || avatarUrl;
                        await user.save();
                    }

                    return done(null, user);
                } catch (err) {
                    return done(err, false);
                }
            }
        )
    );
}