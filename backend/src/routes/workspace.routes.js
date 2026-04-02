/**
 * routes/workspace.routes.js
 *
 * POST   /api/workspaces          — Create workspace (any authed user)
 * GET    /api/workspaces          — List user's workspaces
 * GET    /api/workspaces/:id      — Get single workspace
 * PATCH  /api/workspaces/:id      — Update name/settings  [Admin+]
 * DELETE /api/workspaces/:id      — Delete workspace      [Owner]
 */

import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize, workspaceScope } from '../middleware/authorize.js';
import * as ctrl from '../controllers/workspace.controller.js';

const router = Router();

router.post('/', authenticate, ctrl.create);
router.get('/', authenticate, ctrl.listMine);

// All routes below require membership in the target workspace
router.get('/:workspaceId', authenticate, workspaceScope, ctrl.getOne);
router.patch('/:workspaceId', authenticate, workspaceScope, authorize('admin'), ctrl.update);
router.delete('/:workspaceId', authenticate, workspaceScope, authorize('owner'), ctrl.remove);

export default router;