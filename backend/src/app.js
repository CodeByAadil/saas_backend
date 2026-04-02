/**
 * app.js — Express application factory
 *
 * Returns a fully-configured Express app WITHOUT starting the HTTP server.
 * This separation lets tests import `buildApp()` cleanly.
 *
 * Middleware order matters:
 *   security → parsing → sessions → passport → rate-limit → routes → errors
 */

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import passport from 'passport';

import { env } from './config/env.js';
import { configurePassport } from './config/passport.js';
import { errorHandler } from './middleware/errorHandler.js';
import { rateLimiter } from './middleware/rateLimiter.js';

// ── Route modules ────────────────────────────────────────────────────────────
import authRoutes from './routes/auth.routes.js';
import workspaceRoutes from './routes/workspace.routes.js';
import taskRoutes from './routes/task.routes.js';
import memberRoutes from './routes/member.routes.js';
import aiRoutes from './routes/ai.routes.js';
import billingRoutes from './routes/billing.routes.js';
import fileRoutes from './routes/file.routes.js';

export function buildApp() {
    const app = express();

    // ── Security headers ───────────────────────────────────────────────────────
    app.use(helmet());

    // ── CORS ───────────────────────────────────────────────────────────────────
    // Allow credentials (cookies) from the frontend origin only.
    app.use(
        cors({
            origin: env.FRONTEND_URL,
            credentials: true,
            methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
            allowedHeaders: ['Content-Type', 'Authorization'],
        })
    );

    // ── Request logging ────────────────────────────────────────────────────────
    if (env.NODE_ENV !== 'test') {
        app.use(morgan(env.NODE_ENV === 'production' ? 'combined' : 'dev'));
    }

    // ── Body parsers ───────────────────────────────────────────────────────────
    // Stripe webhooks require the raw body — mount that BEFORE express.json().
    app.use(
        '/api/billing/webhook',
        express.raw({ type: 'application/json' })  // ← must stay raw for Stripe sig verification
    );
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: true }));
    app.use(cookieParser());

    // ── Passport (JWT + Google OAuth strategies) ───────────────────────────────
    configurePassport(passport);
    app.use(passport.initialize());
    // Note: NO passport.session() — we are stateless (JWT), not cookie-session.

    // ── Global rate limiter ────────────────────────────────────────────────────
    app.use('/api/', rateLimiter);

    // ── Health check (no auth, no rate limit) ─────────────────────────────────
    app.get('/health', (_req, res) => res.json({ status: 'ok', ts: Date.now() }));

    // ── API routes ─────────────────────────────────────────────────────────────
    app.use('/api/auth', authRoutes);
    app.use('/api/workspaces', workspaceRoutes);
    app.use('/api/workspaces/:workspaceId/tasks', taskRoutes);
    app.use('/api/workspaces/:workspaceId/members', memberRoutes);
    app.use('/api/workspaces/:workspaceId/ai', aiRoutes);
    app.use('/api/billing', billingRoutes);
    app.use('/api/files', fileRoutes);

    // ── 404 handler ────────────────────────────────────────────────────────────
    app.use((_req, res) => res.status(404).json({ error: 'Not found' }));

    // ── Centralised error handler (must be last) ───────────────────────────────
    app.use(errorHandler);

    return app;
}