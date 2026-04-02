/**
 * routes/file.routes.js
 * GET /api/files/presigned-url   — issue a PUT URL for direct S3 upload
 * GET /api/files/download-url    — issue a GET URL for secure download
 */

import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { getPresignedUploadUrl, getPresignedDownloadUrl } from '../services/s3.service.js';

const router = Router();

const ALLOWED_TYPES = new Set([
    'image/jpeg', 'image/png', 'image/gif', 'image/webp',
    'application/pdf',
    'text/plain', 'text/csv',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

// ── GET /api/files/presigned-url ──────────────────────────────────────────────
router.get('/presigned-url', authenticate, async (req, res, next) => {
    try {
        const { filename, contentType, workspaceId } = req.query;

        if (!filename || !contentType || !workspaceId) {
            return res.status(400).json({ error: 'filename, contentType and workspaceId are required' });
        }

        // Allowlist content types to prevent arbitrary file uploads
        if (!ALLOWED_TYPES.has(contentType)) {
            return res.status(400).json({ error: `Content type '${contentType}' is not allowed` });
        }

        // Verify the user belongs to the workspace they're uploading for
        const { default: WorkspaceMember } = await import('../models/WorkspaceMember.js');
        const membership = await WorkspaceMember.findOne({
            workspaceId,
            userId: req.user.id,
        });
        if (!membership) {
            return res.status(403).json({ error: 'Not a member of this workspace' });
        }

        const { uploadUrl, s3Key } = await getPresignedUploadUrl(filename, contentType, workspaceId);
        return res.json({ uploadUrl, s3Key });
    } catch (err) {
        next(err);
    }
});

// ── GET /api/files/download-url ───────────────────────────────────────────────
router.get('/download-url', authenticate, async (req, res, next) => {
    try {
        const { s3Key } = req.query;
        if (!s3Key) return res.status(400).json({ error: 's3Key is required' });

        // Basic ownership check: key must start with a workspace the user belongs to
        const workspaceId = s3Key.split('/')[1]; // workspaces/{workspaceId}/...
        const { default: WorkspaceMember } = await import('../models/WorkspaceMember.js');
        const membership = await WorkspaceMember.findOne({ workspaceId, userId: req.user.id });
        if (!membership) {
            return res.status(403).json({ error: 'Access denied' });
        }

        const downloadUrl = await getPresignedDownloadUrl(s3Key);
        return res.json({ downloadUrl });
    } catch (err) {
        next(err);
    }
});

export default router;