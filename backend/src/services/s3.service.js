/**
 * services/s3.service.js
 *
 * Three operations:
 *   getPresignedUploadUrl(key, contentType)  → PUT URL (client uploads directly)
 *   getPresignedDownloadUrl(key)             → GET URL (time-limited download)
 *   deleteObject(key)                        → remove from bucket
 *
 * Frontend upload flow:
 *   1. GET  /api/files/presigned-url?filename=x&contentType=image/png
 *   2. PUT  <presignedUrl> with the file bytes (directly from browser → S3)
 *   3. POST /api/workspaces/:id/tasks/:id/attachments { s3Key }
 */

import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'crypto';
import path from 'path';
import { env } from '../config/env.js';

const s3 = new S3Client({
    region: env.AWS_REGION,
    credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    },
});

const UPLOAD_URL_TTL = 300;   // 5 minutes — enough for client-side upload
const DOWNLOAD_URL_TTL = 3600;  // 1 hour

/**
 * Generates a pre-signed PUT URL.
 * The caller (frontend) uses this URL to upload a file directly to S3.
 *
 * @param {string} originalFilename  — e.g. "screenshot.png"
 * @param {string} contentType       — e.g. "image/png"
 * @param {string} workspaceId       — used to namespace the S3 key
 * @returns {{ uploadUrl: string, s3Key: string }}
 */
export async function getPresignedUploadUrl(originalFilename, contentType, workspaceId) {
    // Sanitize filename and generate a collision-resistant key
    const ext = path.extname(originalFilename).toLowerCase().replace(/[^.a-z0-9]/g, '');
    const uid = crypto.randomBytes(16).toString('hex');
    const s3Key = `workspaces/${workspaceId}/attachments/${uid}${ext}`;

    const command = new PutObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: s3Key,
        ContentType: contentType,
        // Prevent public access — all reads go through presigned GET URLs
        ACL: 'private',
    });

    const uploadUrl = await getSignedUrl(s3, command, { expiresIn: UPLOAD_URL_TTL });
    return { uploadUrl, s3Key };
}

/**
 * Generates a pre-signed GET URL for secure, time-limited file access.
 */
export async function getPresignedDownloadUrl(s3Key) {
    const command = new GetObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: s3Key,
    });
    return getSignedUrl(s3, command, { expiresIn: DOWNLOAD_URL_TTL });
}

/**
 * Permanently deletes an object from S3.
 * Called when a user removes an attachment from a task.
 */
export async function deleteObject(s3Key) {
    const command = new DeleteObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: s3Key,
    });
    await s3.send(command);
}