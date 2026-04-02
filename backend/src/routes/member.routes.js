/**
 * routes/member.routes.js
 * Base: /api/workspaces/:workspaceId/members
 */

import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize, workspaceScope } from '../middleware/authorize.js';
import * as ctrl from '../controllers/member.controller.js';

const router = Router({ mergeParams: true });
const guard = [authenticate, workspaceScope];

router.get('/', ...guard, ctrl.list);
router.post('/invite', ...guard, authorize('admin'), ctrl.invite);
router.post('/accept', authenticate, ctrl.accept); // no workspaceScope — user isn't a member yet
router.patch('/:userId/role', ...guard, authorize('owner'), ctrl.changeRole);
router.delete('/:userId', ...guard, authorize('admin'), ctrl.remove);

export default router;