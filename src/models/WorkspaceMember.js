/**
 * models/WorkspaceMember.js
 * Join table between User ↔ Workspace with a role column.
 */
import mongoose2, { Schema as Schema2 } from 'mongoose';

const workspaceMemberSchema = new Schema2(
    {
        workspaceId: { type: Schema2.Types.ObjectId, ref: 'Workspace', required: true },
        userId: { type: Schema2.Types.ObjectId, ref: 'User', required: true },
        role: {
            type: String,
            enum: ['owner', 'admin', 'member'],
            default: 'member',
        },
        joinedAt: { type: Date, default: Date.now },
    },
    { timestamps: false }
);

// Compound unique index: a user can only have one role per workspace
workspaceMemberSchema.index({ workspaceId: 1, userId: 1 }, { unique: true });
workspaceMemberSchema.index({ userId: 1 });

const WorkspaceMember = mongoose2.model('WorkspaceMember', workspaceMemberSchema);
export { WorkspaceMember };
export default WorkspaceMember;