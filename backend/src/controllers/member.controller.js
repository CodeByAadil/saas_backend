/**
 * controllers/member.controller.js
 */

import jwt from 'jsonwebtoken';
import WorkspaceMember from '../models/WorkspaceMember.js';
import Workspace from '../models/Workspace.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { getIO } from '../sockets/index.js';
import { revokeAllRefreshTokens } from '../config/redis.js';

// ── GET /members ──────────────────────────────────────────────────────────────
export async function list(req, res, next) {
    try {
        const members = await WorkspaceMember.find({ workspaceId: req.workspaceId })
            .populate('userId', 'name email avatarUrl')
            .lean();

        return res.json({
            members: members.map((m) => ({
                ...m.userId,
                role: m.role,
                joinedAt: m.joinedAt,
                memberId: m._id,
            })),
        });
    } catch (err) {
        next(err);
    }
}

// ── POST /members/invite ──────────────────────────────────────────────────────
// Issues a short-lived signed invite token and emails it.
export async function invite(req, res, next) {
    try {
        const { email, role = 'member' } = req.body;
        if (!email) return res.status(400).json({ error: 'email is required' });

        const workspace = await Workspace.findById(req.workspaceId).lean();
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        // Sign an invite token valid for 48 hours
        const inviteToken = jwt.sign(
            { workspaceId: req.workspaceId, email: email.toLowerCase(), role },
            env.JWT_ACCESS_SECRET,
            { expiresIn: '48h' }
        );

        const inviteUrl = `${env.FRONTEND_URL}/invite/accept?token=${inviteToken}`;

        // Send email (fire and forget — don't block the response)
        import('../services/email.service.js').then(({ sendInviteEmail }) => {
            sendInviteEmail({ to: email, inviteUrl, workspaceName: workspace.name })
                .catch((e) => console.error('[invite] Email failed:', e.message));
        });

        // In development, return the URL directly so you can test without real email
        const response = { message: `Invite sent to ${email}` };
        if (env.NODE_ENV === 'development') response.inviteUrl = inviteUrl;

        return res.json(response);
    } catch (err) {
        next(err);
    }
}

// ── POST /members/accept ──────────────────────────────────────────────────────
// Called by the invited user after clicking the email link.
export async function accept(req, res, next) {
    try {
        const { token } = req.body;
        if (!token) return res.status(400).json({ error: 'Invite token is required' });

        let payload;
        try {
            payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
        } catch {
            return res.status(400).json({ error: 'Invalid or expired invite link' });
        }

        const { workspaceId, email, role } = payload;

        // Verify the authenticated user's email matches the invite
        if (req.user.email.toLowerCase() !== email.toLowerCase()) {
            return res.status(403).json({
                error: 'This invite was sent to a different email address',
            });
        }

        // Upsert membership (idempotent — clicking the link twice is safe)
        await WorkspaceMember.findOneAndUpdate(
            { workspaceId, userId: req.user.id },
            { workspaceId, userId: req.user.id, role, joinedAt: new Date() },
            { upsert: true, new: true }
        );

        // Update memberCount on workspace
        await Workspace.findByIdAndUpdate(workspaceId, { $inc: { memberCount: 1 } });

        getIO().to(`workspace:${workspaceId}`).emit('member:joined', {
            userId: req.user.id, email: req.user.email, role,
        });

        return res.json({ message: 'You have joined the workspace', workspaceId });
    } catch (err) {
        next(err);
    }
}

// ── PATCH /members/:userId/role ───────────────────────────────────────────────
export async function changeRole(req, res, next) {
    try {
        const { role } = req.body;
        const validRoles = ['admin', 'member']; // owner cannot be re-assigned via API
        if (!validRoles.includes(role)) {
            return res.status(400).json({ error: `role must be one of: ${validRoles.join(', ')}` });
        }

        // Prevent the owner from demoting themselves
        if (req.params.userId === req.user.id) {
            return res.status(400).json({ error: 'You cannot change your own role' });
        }

        const membership = await WorkspaceMember.findOneAndUpdate(
            { workspaceId: req.workspaceId, userId: req.params.userId },
            { $set: { role } },
            { new: true }
        );

        if (!membership) return res.status(404).json({ error: 'Member not found' });

        // Revoke all refresh tokens so the new role takes effect on next login
        await revokeAllRefreshTokens(req.params.userId);

        return res.json({ membership });
    } catch (err) {
        next(err);
    }
}

// ── DELETE /members/:userId ───────────────────────────────────────────────────
export async function remove(req, res, next) {
    try {
        // Prevent removing the workspace owner
        const workspace = await Workspace.findById(req.workspaceId).lean();
        if (workspace?.ownerId?.toString() === req.params.userId) {
            return res.status(400).json({ error: 'Cannot remove the workspace owner' });
        }

        const membership = await WorkspaceMember.findOneAndDelete({
            workspaceId: req.workspaceId,
            userId: req.params.userId,
        });

        if (!membership) return res.status(404).json({ error: 'Member not found' });

        await Workspace.findByIdAndUpdate(req.workspaceId, { $inc: { memberCount: -1 } });

        // Revoke tokens — removed member shouldn't be able to make API calls
        await revokeAllRefreshTokens(req.params.userId);

        getIO().to(`workspace:${req.workspaceId}`).emit('member:removed', {
            userId: req.params.userId,
        });

        return res.json({ message: 'Member removed' });
    } catch (err) {
        next(err);
    }
}