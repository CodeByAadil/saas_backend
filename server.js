/**
 * server.js — Entry point
 * Boots the HTTP server, binds Socket.io, and starts listening.
 * All Express/Socket config lives in app.js to keep this file minimal
 * and make integration-testing easier (import app without starting the server).
 */

import { createServer } from 'http';
import { connectDB } from './src/config/db.js';
import { connectRedis } from './src/config/redis.js';
import { buildApp } from './src/app.js';
import { initSockets } from './src/sockets/index.js';
import { env } from './src/config/env.js';

async function bootstrap() {
    // ── 1. Validate env vars (throws on missing/malformed) ──────────────────
    //    env.js uses zod; any misconfiguration surfaces here before anything else.

    // ── 2. Connect to data stores ────────────────────────────────────────────
    await connectDB();
    await connectRedis();

    // ── 3. Build Express app ─────────────────────────────────────────────────
    const app = buildApp();
    const httpServer = createServer(app);

    // ── 4. Attach Socket.io to the same HTTP server ──────────────────────────
    initSockets(httpServer);

    // ── 5. Listen ────────────────────────────────────────────────────────────
    httpServer.listen(env.PORT, () => {
        console.log(`[server] ✓ Listening on port ${env.PORT} (${env.NODE_ENV})`);
    });

    // ── 6. Graceful shutdown ─────────────────────────────────────────────────
    const shutdown = (signal) => {
        console.log(`[server] ${signal} received — shutting down gracefully`);
        httpServer.close(() => {
            console.log('[server] HTTP server closed');
            process.exit(0);
        });
        // Force exit after 10 s if connections won't drain
        setTimeout(() => process.exit(1), 10_000).unref();
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

bootstrap().catch((err) => {
    console.error('[server] Fatal startup error:', err);
    process.exit(1);
});