/**
 * config/db.js — MongoDB connection via Mongoose
 *
 * Design decisions:
 *  - Single connection pool shared across the process (Mongoose default).
 *  - `strictQuery: true` — unknown fields in queries throw, catching bugs early.
 *  - Event listeners re-log on reconnect so ops teams see connection state in logs.
 *  - `connectDB` is idempotent — safe to call multiple times (Mongoose guards this).
 */

import mongoose from 'mongoose';
import { env } from './env.js';

// ── Connection options ────────────────────────────────────────────────────────
const MONGOOSE_OPTIONS = {
    // Recommended for Atlas / replica sets — gives connection-level retries
    serverSelectionTimeoutMS: 5_000,   // fail fast on misconfigured MONGO_URI
    socketTimeoutMS: 45_000,
    // Pool size: tune based on expected concurrent requests per dyno/container
    maxPoolSize: 10,
    minPoolSize: 2,
};

mongoose.set('strictQuery', true);

// ── Connection event listeners ────────────────────────────────────────────────
mongoose.connection.on('connected', () =>
    console.log('[db] ✓ MongoDB connected:', mongoose.connection.host)
);
mongoose.connection.on('disconnected', () =>
    console.warn('[db] MongoDB disconnected — attempting to reconnect…')
);
mongoose.connection.on('error', (err) =>
    console.error('[db] MongoDB error:', err.message)
);

/**
 * Opens the Mongoose connection.
 * Called once in server.js before the HTTP server starts listening.
 */
export async function connectDB() {
    if (mongoose.connection.readyState !== 0) {
        // Already connected or connecting — skip
        return;
    }
    await mongoose.connect(env.MONGO_URI, MONGOOSE_OPTIONS);
}

/**
 * Gracefully closes the Mongoose connection.
 * Useful in tests and graceful-shutdown handlers.
 */
export async function disconnectDB() {
    await mongoose.connection.close();
    console.log('[db] MongoDB connection closed');
}