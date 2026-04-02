/**
 * middleware/errorHandler.js — Centralised error handler
 *
 * Must be registered LAST in app.js (after all routes).
 * Handles Mongoose validation errors, JWT errors, and generic 500s.
 * Never leaks stack traces to clients in production.
 */

import { env } from '../config/env.js';

export function errorHandler(err, req, res, _next) {
    console.error(`[error] ${req.method} ${req.path}:`, err.message);

    // ── Mongoose validation error ──────────────────────────────────────────────
    if (err.name === 'ValidationError') {
        const errors = Object.values(err.errors).map((e) => e.message);
        return res.status(400).json({ error: 'Validation failed', details: errors });
    }

    // ── Mongoose duplicate key ─────────────────────────────────────────────────
    if (err.code === 11000) {
        const field = Object.keys(err.keyValue ?? {})[0] ?? 'field';
        return res.status(409).json({ error: `Duplicate value for ${field}` });
    }

    // ── Mongoose cast error (invalid ObjectId) ─────────────────────────────────
    if (err.name === 'CastError') {
        return res.status(400).json({ error: `Invalid ${err.path}: ${err.value}` });
    }

    // ── JWT errors (shouldn't normally reach here — Passport handles them) ─────
    if (err.name === 'JsonWebTokenError') {
        return res.status(401).json({ error: 'Invalid token' });
    }
    if (err.name === 'TokenExpiredError') {
        return res.status(401).json({ error: 'Token expired' });
    }

    // ── Generic HTTP errors (thrown with err.status) ───────────────────────────
    if (err.status) {
        return res.status(err.status).json({ error: err.message });
    }

    // ── Unhandled server error ─────────────────────────────────────────────────
    const statusCode = res.statusCode && res.statusCode !== 200 ? res.statusCode : 500;
    return res.status(statusCode).json({
        error: 'Internal server error',
        // Only expose stack traces in development
        ...(env.NODE_ENV === 'development' && { detail: err.message, stack: err.stack }),
    });
}