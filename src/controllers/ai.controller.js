/**
 * controllers/ai.controller.js
 *
 * The `generateTasks` endpoint follows an async-job pattern:
 *   1. Validate input and return 202 Accepted immediately
 *   2. Process in the background (here: inline async, production: BullMQ queue)
 *   3. Push result via Socket.io `ai:summary:ready` event
 *
 * This prevents request timeouts on slow AI API responses and gives
 * the frontend a clean loading state.
 */

import Task from '../models/Task.js';
import Workspace from '../models/Workspace.js';
import { getIO } from '../sockets/index.js';
import * as aiSvc from '../services/ai.service.js';

// ── POST /ai/summarize/:taskId ────────────────────────────────────────────────
export async function summarize(req, res, next) {
    try {
        const task = await Task.findOne({
            _id: req.params.taskId,
            workspaceId: req.workspaceId,
        });
        if (!task) return res.status(404).json({ error: 'Task not found' });

        // Return 202 immediately — AI call happens async
        res.status(202).json({ message: 'Summarization started', taskId: task._id });

        // Process after response is sent
        try {
            const summary = await aiSvc.summarizeTask(task);

            // Persist the summary on the task document
            task.aiSummary = summary;
            await task.save();

            // Push to all clients viewing this workspace
            getIO().to(`workspace:${req.workspaceId}`).emit('ai:summary:ready', {
                taskId: task._id,
                summary,
            });
        } catch (aiErr) {
            console.error('[ai] summarize failed:', aiErr.message);
            getIO().to(`workspace:${req.workspaceId}`).emit('ai:error', {
                taskId: task._id,
                message: 'Failed to generate summary',
            });
        }
    } catch (err) {
        next(err);
    }
}

// ── POST /ai/generate-tasks ───────────────────────────────────────────────────
export async function generateTasks(req, res, next) {
    try {
        const { prompt, count = 5 } = req.body;
        if (!prompt?.trim()) {
            return res.status(400).json({ error: 'prompt is required' });
        }
        if (count < 1 || count > 20) {
            return res.status(400).json({ error: 'count must be between 1 and 20' });
        }

        const workspace = await Workspace.findById(req.workspaceId).lean();
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        // Return 202 immediately
        res.status(202).json({ message: 'Task generation started', prompt, count });

        // Background processing
        try {
            const aiTasks = await aiSvc.generateTasks(
                prompt.trim(),
                parseInt(count, 10),
                workspace.name
            );

            // Bulk-insert into MongoDB, all scoped to this workspace
            const docs = aiTasks.map((t) => ({
                ...t,
                workspaceId: req.workspaceId,
                createdBy: req.user.id,
                status: 'todo',
            }));

            const created = await Task.insertMany(docs);

            // Notify all workspace members
            getIO().to(`workspace:${req.workspaceId}`).emit('ai:tasks:generated', {
                tasks: created,
                prompt,
            });
        } catch (aiErr) {
            console.error('[ai] generate-tasks failed:', aiErr.message);
            getIO().to(`workspace:${req.workspaceId}`).emit('ai:error', {
                message: 'Failed to generate tasks. Please try again.',
            });
        }
    } catch (err) {
        next(err);
    }
}

// ── POST /ai/workspace-report ─────────────────────────────────────────────────
export async function workspaceReport(req, res, next) {
    try {
        const workspace = await Workspace.findById(req.workspaceId).lean();
        if (!workspace) return res.status(404).json({ error: 'Workspace not found' });

        const tasks = await Task.find({ workspaceId: req.workspaceId })
            .select('title status priority')
            .lean();

        const report = await aiSvc.generateWorkspaceReport(workspace, tasks);

        return res.json({ report });
    } catch (err) {
        next(err);
    }
}