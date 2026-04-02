/**
 * routes/task.routes.js
 * Base path: /api/workspaces/:workspaceId/tasks
 *
 * All routes require JWT + workspace membership.
 * Destructive operations require Admin role.
 */

import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize, workspaceScope } from '../middleware/authorize.js';
import * as ctrl from '../controllers/task.controller.js';

const router = Router({ mergeParams: true }); // inherit :workspaceId from parent

const guard = [authenticate, workspaceScope];

router.get('/', ...guard, ctrl.list);
router.post('/', ...guard, ctrl.create);
router.get('/:taskId', ...guard, ctrl.getOne);
router.put('/:taskId', ...guard, ctrl.update);
router.patch('/:taskId/status', ...guard, ctrl.updateStatus);
router.delete('/:taskId', ...guard, authorize('admin'), ctrl.remove);
router.post('/:taskId/attachments', ...guard, ctrl.addAttachment);
router.delete('/:taskId/attachments/:key', ...guard, ctrl.removeAttachment);

export default router;