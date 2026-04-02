/**
 * controllers/workspace.controller.js
 */

import slugify from '../utils/slugify.js';
import Workspace from '../models/Workspace.js';
import WorkspaceMember from '../models/WorkspaceMember.js';
import Subscription from '../models/Task.js'; // re-exported below
import { getIO } from '../sockets/index.js';
import mongoose from 'mongoose';

// ── Lazy import Subscription to avoid circular model imports ──────────────────
async function getSubscriptionModel() {
    const mod = await import('../models/Task.js');
    // Task.js exports Subscription as a named export from the same file
    // In the real split-file setup, import directly from models/Subscription.js
    const { default: SubscriptionModel } = await import('../models/Subscription.js');
    return SubscriptionModel;
}

// ── POST /api/workspaces ──────────────────────────────────────────────────────
export async function create(req, res, next) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        const { name } = req.body;
        if (!name?.trim()) {
            return res.status(400).json({ error: 'Workspace name is required' });
        }

        // Generate a unique slug
        let slug = slugify(name);
        const clash = await Workspace.findOne({ slug }).lean();
        if (clash) slug = `${slug}-${Date.now().toString(36)}`;

        // 1. Create workspace
        const [workspace] = await Workspace.create(
            [{ name: name.trim(), slug, ownerId: req.user.id }],
            { session }
        );

        // 2. Create owner membership
        await WorkspaceMember.create(
            [{ workspaceId: workspace._id, userId: req.user.id, role: 'owner' }],
            { session }
        );

        // 3. Seed free subscription
        const SubscriptionModel = await getSubscriptionModel();
        await SubscriptionModel.create(
            [{ workspaceId: workspace._id, stripeCustomerId: `pending_${workspace._id}`, plan: 'free' }],
            { session }
        );

        await session.commitTransaction();

        return res.status(201).json({ workspace });
    } catch (err) {
        await session.abortTransaction();
        next(err);
    } finally {
        session.endSession();
    }
}

// ── GET /api/workspaces ───────────────────────────────────────────────────────
export async function listMine(req, res, next) {
    try {
        const memberships = await WorkspaceMember.find({ userId: req.user.id })
            .populate('workspaceId')
            .lean();

        const workspaces = memberships.map((m) => ({
            ...m.workspaceId,
            role: m.role,
        }));

        return res.json({ workspaces });
    } catch (err) {
        next(err);
    }
}

// ── GET /api/workspaces/:workspaceId ──────────────────────────────────────────
export async function getOne(req, res, next) {
    try {
        const workspace = await Workspace.findById(req.workspaceId).lean();
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        const membership = await WorkspaceMember.findOne({
            workspaceId: req.workspaceId,
            userId: req.user.id,
        }).lean();

        return res.json({ workspace: { ...workspace, role: membership?.role } });
    } catch (err) {
        next(err);
    }
}

// ── PATCH /api/workspaces/:workspaceId ────────────────────────────────────────
export async function update(req, res, next) {
    try {
        const allowed = ['name', 'logoUrl'];
        const updates = {};
        for (const key of allowed) {
            if (req.body[key] !== undefined) updates[key] = req.body[key];
        }

        if (updates.name) {
            updates.slug = slugify(updates.name);
        }

        const workspace = await Workspace.findByIdAndUpdate(
            req.workspaceId,
            { $set: updates },
            { new: true, runValidators: true }
        ).lean();

        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        getIO().to(`workspace:${req.workspaceId}`).emit('workspace:updated', workspace);
        return res.json({ workspace });
    } catch (err) {
        next(err);
    }
}

// ── DELETE /api/workspaces/:workspaceId ───────────────────────────────────────
export async function remove(req, res, next) {
    const session = await mongoose.startSession();
    session.startTransaction();
    try {
        // Cascade-delete all workspace data
        const { default: Task } = await import('../models/Task.js');
        const SubscriptionModel = await getSubscriptionModel();

        await Promise.all([
            Workspace.deleteOne({ _id: req.workspaceId }, { session }),
            WorkspaceMember.deleteMany({ workspaceId: req.workspaceId }, { session }),
            Task.deleteMany({ workspaceId: req.workspaceId }, { session }),
            SubscriptionModel.deleteOne({ workspaceId: req.workspaceId }, { session }),
        ]);

        await session.commitTransaction();

        getIO().to(`workspace:${req.workspaceId}`).emit('workspace:deleted', { workspaceId: req.workspaceId });
        return res.json({ message: 'Workspace deleted' });
    } catch (err) {
        await session.abortTransaction();
        next(err);
    } finally {
        session.endSession();
    }
}