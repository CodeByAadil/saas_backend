/**
 * sockets/index.js — Socket.io initialisation
 *
 * Security model:
 *  - Every connection MUST present a valid JWT in the handshake auth object.
 *  - On `join:workspace`, we verify the user's workspaceId claim matches the
 *    room they're trying to join. Cross-tenant event leakage is impossible.
 *
 * Emitting from REST controllers:
 *  import { getIO } from '../sockets/index.js';
 *  getIO().to(`workspace:${workspaceId}`).emit('task:created', payload);
 */

import { Server } from 'socket.io';
import { verifyAccessToken } from '../utils/jwt.js';
import { env } from '../config/env.js';

let io = null;

/**
 * Attaches Socket.io to the HTTP server and registers all event handlers.
 * Called once in server.js.
 * @param {import('http').Server} httpServer
 */
export function initSockets(httpServer) {
    io = new Server(httpServer, {
        cors: {
            origin: env.FRONTEND_URL,
            credentials: true,
        },
        // Prefer WebSocket, fall back to long-polling
        transports: ['websocket', 'polling'],
    });

    // ── JWT authentication middleware ──────────────────────────────────────────
    // Runs before every connection is accepted.
    io.use((socket, next) => {
        try {
            // Frontend sends:  socket = io(url, { auth: { token: accessToken } })
            const token = socket.handshake.auth?.token
                ?? socket.handshake.headers?.authorization?.replace('Bearer ', '');

            if (!token) {
                return next(new Error('Authentication required'));
            }

            const payload = verifyAccessToken(token);
            // Attach decoded claims to the socket for use in event handlers
            socket.user = {
                id: payload.sub,
                email: payload.email,
                workspaceId: payload.workspaceId,
                role: payload.role,
            };
            return next();
        } catch (err) {
            return next(new Error(err.message === 'jwt expired' ? 'Token expired' : 'Invalid token'));
        }
    });

    // ── Connection handler ─────────────────────────────────────────────────────
    io.on('connection', (socket) => {
        console.log(`[socket] Client connected: ${socket.id} (user: ${socket.user?.id})`);

        // ── join:workspace ──────────────────────────────────────────────────────
        // Client calls this immediately after connecting to subscribe to workspace events.
        socket.on('join:workspace', (workspaceId) => {
            // Enforce that the requested room matches the JWT claim
            if (workspaceId !== socket.user?.workspaceId) {
                socket.emit('error', { message: 'Cannot join this workspace' });
                return;
            }
            const room = `workspace:${workspaceId}`;
            socket.join(room);
            console.log(`[socket] ${socket.user.id} joined room ${room}`);
            socket.emit('joined:workspace', { workspaceId });
        });

        // ── leave:workspace ─────────────────────────────────────────────────────
        socket.on('leave:workspace', (workspaceId) => {
            socket.leave(`workspace:${workspaceId}`);
        });

        // ── disconnect ──────────────────────────────────────────────────────────
        socket.on('disconnect', (reason) => {
            console.log(`[socket] Client disconnected: ${socket.id} (${reason})`);
        });
    });

    console.log('[socket] Socket.io initialised');
    return io;
}

/**
 * Returns the Socket.io server instance.
 * Use this in controllers to broadcast events after DB mutations.
 *
 * Example:
 *   getIO().to(`workspace:${workspaceId}`).emit('task:created', task);
 */
export function getIO() {
    if (!io) throw new Error('[socket] Socket.io not initialised — call initSockets() first');
    return io;
}