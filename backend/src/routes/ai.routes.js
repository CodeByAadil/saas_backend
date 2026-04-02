/**
 * routes/ai.routes.js
 * Base: /api/workspaces/:workspaceId/ai
 */

import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize, workspaceScope } from '../middleware/authorize.js';
import * as ctrl from '../controllers/ai.controller.js';

const router = Router({ mergeParams: true });
const guard = [authenticate, workspaceScope];

// Summarise a single task — any member can trigger
router.post('/summarize/:taskId', ...guard, ctrl.summarize);

// Generate a task list from a prompt — admin only (creates DB records)
router.post('/generate-tasks', ...guard, authorize('admin'), ctrl.generateTasks);

// Workspace-level status digest — admin only
router.post('/workspace-report', ...guard, authorize('admin'), ctrl.workspaceReport);

export default router;