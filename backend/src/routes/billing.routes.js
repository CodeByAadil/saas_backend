/**
 * routes/billing.routes.js
 */

import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { authorize, workspaceScope } from '../middleware/authorize.js';
import * as ctrl from '../controllers/billing.controller.js';

const router = Router();

// Webhook must be FIRST — uses raw body parser (set in app.js), no auth
router.post('/webhook', ctrl.stripeWebhook);

// All other billing routes require Owner role
router.post('/checkout', authenticate, ctrl.checkout);
router.post('/portal', authenticate, ctrl.portal);
router.get('/subscription/:workspaceId', authenticate, workspaceScope, authorize('owner'), ctrl.getSubscription);

export default router;