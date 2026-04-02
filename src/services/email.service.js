/**
 * services/email.service.js
 *
 * Thin wrapper around a transactional email provider.
 * Currently uses Nodemailer with SMTP (works with SendGrid, Mailgun, SES, etc.)
 * Swap `createTransport` config for your provider.
 *
 * All email functions are fire-and-forget safe — callers should .catch() them.
 */

import nodemailer from 'nodemailer';
import { env } from '../config/env.js';

// ── Transport ─────────────────────────────────────────────────────────────────
// In development, use Ethereal (fake SMTP) — nodemailer creates a test account.
// In production, replace with your real SMTP credentials.

let transporter;

async function getTransporter() {
    if (transporter) return transporter;

    if (env.NODE_ENV === 'development') {
        const testAccount = await nodemailer.createTestAccount();
        transporter = nodemailer.createTransport({
            host: 'smtp.ethereal.email',
            port: 587,
            secure: false,
            auth: {
                user: testAccount.user,
                pass: testAccount.pass,
            },
        });
        console.log('[email] Using Ethereal test account:', testAccount.user);
    } else {
        // Production: set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS in env
        transporter = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port: parseInt(process.env.SMTP_PORT ?? '587', 10),
            secure: process.env.SMTP_SECURE === 'true',
            auth: {
                user: process.env.SMTP_USER,
                pass: process.env.SMTP_PASS,
            },
        });
    }

    return transporter;
}

const FROM_ADDRESS = process.env.EMAIL_FROM ?? 'ProjectAI <noreply@projectai.com>';

// ── Email templates ───────────────────────────────────────────────────────────

/**
 * Sends a workspace invitation email.
 * @param {{ to: string, inviteUrl: string, workspaceName: string }} params
 */
export async function sendInviteEmail({ to, inviteUrl, workspaceName }) {
    const transport = await getTransporter();

    const info = await transport.sendMail({
        from: FROM_ADDRESS,
        to,
        subject: `You've been invited to join ${workspaceName} on ProjectAI`,
        text: `
You've been invited to join the "${workspaceName}" workspace on ProjectAI.

Click the link below to accept your invitation (valid for 48 hours):
${inviteUrl}

If you did not expect this invitation, you can safely ignore this email.
`.trim(),
        html: `
<p>You've been invited to join the <strong>${workspaceName}</strong> workspace on ProjectAI.</p>
<p><a href="${inviteUrl}" style="background:#6366f1;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;display:inline-block;margin:16px 0">Accept Invitation</a></p>
<p style="color:#888;font-size:12px">This link expires in 48 hours. If you did not expect this, ignore this email.</p>
`.trim(),
    });

    if (env.NODE_ENV === 'development') {
        console.log('[email] Preview URL:', nodemailer.getTestMessageUrl(info));
    }
}

/**
 * Sends a password reset email.
 * @param {{ to: string, resetUrl: string }} params
 */
export async function sendPasswordResetEmail({ to, resetUrl }) {
    const transport = await getTransporter();
    await transport.sendMail({
        from: FROM_ADDRESS,
        to,
        subject: 'Reset your ProjectAI password',
        text: `Reset your password: ${resetUrl}\n\nThis link expires in 1 hour.`,
        html: `
<p>Click below to reset your ProjectAI password (link expires in 1 hour):</p>
<p><a href="${resetUrl}" style="background:#6366f1;color:#fff;padding:10px 20px;border-radius:6px;text-decoration:none;display:inline-block">Reset Password</a></p>
`.trim(),
    });
}