/**
 * controllers/task.controller.js
 *
 * Every query is scoped to req.workspaceId (set by workspaceScope middleware).
 * After every mutation we broadcast the change via Socket.io so all
 * connected clients on the workspace board update in real-time.
 */

import Task from '../models/Task.js';
import { getIO } from '../sockets/index.js';
import { paginate } from '../utils/pagination.js';

// ── GET /tasks ────────────────────────────────────────────────────────────────
// Supports filtering by status, priority, assignee + cursor-based pagination.
export async function list(req, res, next) {
    try {
        const { status, priority, assigneeId, search, page = 1, limit = 20 } = req.query;

        const filter = { workspaceId: req.workspaceId };
        if (status) filter.status = status;
        if (priority) filter.priority = priority;
        if (assigneeId) filter.assigneeId = assigneeId;
        if (search) {
            filter.$or = [
                { title: { $regex: search, $options: 'i' } },
                { description: { $regex: search, $options: 'i' } },
            ];
        }

        const { data: tasks, meta } = await paginate(Task, filter, {
            page: parseInt(page, 10),
            limit: Math.min(parseInt(limit, 10), 100), // hard cap
            sort: { createdAt: -1 },
            populate: [
                { path: 'createdBy', select: 'name avatarUrl' },
                { path: 'assigneeId', select: 'name avatarUrl' },
            ],
        });

        return res.json({ tasks, meta });
    } catch (err) {
        next(err);
    }
}

// ── POST /tasks ───────────────────────────────────────────────────────────────
export async function create(req, res, next) {
    try {
        const { title, description, status, priority, assigneeId, dueDate, tags } = req.body;

        if (!title?.trim()) {
            return res.status(400).json({ error: 'Task title is required' });
        }

        const task = await Task.create({
            workspaceId: req.workspaceId,
            createdBy: req.user.id,
            title: title.trim(),
            description,
            status,
            priority,
            assigneeId: assigneeId || null,
            dueDate: dueDate || null,
            tags: tags || [],
        });

        await task.populate([
            { path: 'createdBy', select: 'name avatarUrl' },
            { path: 'assigneeId', select: 'name avatarUrl' },
        ]);

        getIO().to(`workspace:${req.workspaceId}`).emit('task:created', task);
        return res.status(201).json({ task });
    } catch (err) {
        next(err);
    }
}

// ── GET /tasks/:taskId ────────────────────────────────────────────────────────
export async function getOne(req, res, next) {
    try {
        const task = await Task.findOne({
            _id: req.params.taskId,
            workspaceId: req.workspaceId,
        }).populate([
            { path: 'createdBy', select: 'name avatarUrl email' },
            { path: 'assigneeId', select: 'name avatarUrl email' },
        ]);

        if (!task) return res.status(404).json({ error: 'Task not found' });
        return res.json({ task });
    } catch (err) {
        next(err);
    }
}

// ── PUT /tasks/:taskId ────────────────────────────────────────────────────────
export async function update(req, res, next) {
    try {
        const allowed = ['title', 'description', 'status', 'priority', 'assigneeId', 'dueDate', 'tags'];
        const updates = {};
        for (const key of allowed) {
            if (req.body[key] !== undefined) updates[key] = req.body[key];
        }

        const task = await Task.findOneAndUpdate(
            { _id: req.params.taskId, workspaceId: req.workspaceId },
            { $set: updates },
            { new: true, runValidators: true }
        ).populate([
            { path: 'createdBy', select: 'name avatarUrl' },
            { path: 'assigneeId', select: 'name avatarUrl' },
        ]);

        if (!task) return res.status(404).json({ error: 'Task not found' });

        getIO().to(`workspace:${req.workspaceId}`).emit('task:updated', task);
        return res.json({ task });
    } catch (err) {
        next(err);
    }
}

// ── PATCH /tasks/:taskId/status ───────────────────────────────────────────────
// Lightweight endpoint for drag-and-drop board status changes.
export async function updateStatus(req, res, next) {
    try {
        const { status } = req.body;
        const validStatuses = ['todo', 'in_progress', 'in_review', 'done'];
        if (!validStatuses.includes(status)) {
            return res.status(400).json({ error: `status must be one of: ${validStatuses.join(', ')}` });
        }

        const task = await Task.findOneAndUpdate(
            { _id: req.params.taskId, workspaceId: req.workspaceId },
            { $set: { status } },
            { new: true }
        );

        if (!task) return res.status(404).json({ error: 'Task not found' });

        getIO().to(`workspace:${req.workspaceId}`).emit('task:updated', { _id: task._id, status });
        return res.json({ task });
    } catch (err) {
        next(err);
    }
}

// ── DELETE /tasks/:taskId ─────────────────────────────────────────────────────
export async function remove(req, res, next) {
    try {
        const task = await Task.findOneAndDelete({
            _id: req.params.taskId,
            workspaceId: req.workspaceId,
        });

        if (!task) return res.status(404).json({ error: 'Task not found' });

        getIO().to(`workspace:${req.workspaceId}`).emit('task:deleted', { taskId: req.params.taskId });
        return res.json({ message: 'Task deleted' });
    } catch (err) {
        next(err);
    }
}

// ── POST /tasks/:taskId/attachments ───────────────────────────────────────────
// Frontend uploads directly to S3 via presigned URL, then calls this endpoint
// to register the S3 key on the task document.
export async function addAttachment(req, res, next) {
    try {
        const { s3Key } = req.body;
        if (!s3Key) return res.status(400).json({ error: 's3Key is required' });

        const task = await Task.findOneAndUpdate(
            { _id: req.params.taskId, workspaceId: req.workspaceId },
            { $addToSet: { attachments: s3Key } },
            { new: true }
        );

        if (!task) return res.status(404).json({ error: 'Task not found' });

        getIO().to(`workspace:${req.workspaceId}`).emit('task:updated', {
            _id: task._id, attachments: task.attachments,
        });
        return res.json({ task });
    } catch (err) {
        next(err);
    }
}

// ── DELETE /tasks/:taskId/attachments/:key ────────────────────────────────────
export async function removeAttachment(req, res, next) {
    try {
        const s3Key = decodeURIComponent(req.params.key);

        // Remove from S3
        const { deleteObject } = await import('../services/s3.service.js');
        await deleteObject(s3Key);

        const task = await Task.findOneAndUpdate(
            { _id: req.params.taskId, workspaceId: req.workspaceId },
            { $pull: { attachments: s3Key } },
            { new: true }
        );

        if (!task) return res.status(404).json({ error: 'Task not found' });

        return res.json({ task });
    } catch (err) {
        next(err);
    }
}