/**
 * models/Task.js
 * workspaceId is indexed on every query — this is the multi-tenancy field.
 */
import mongoose, { Schema } from 'mongoose';

const taskSchema = new Schema(
    {
        workspaceId: { type: Schema.Types.ObjectId, ref: 'Workspace', required: true },
        createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        assigneeId: { type: Schema.Types.ObjectId, ref: 'User', default: null },

        title: { type: String, required: true, trim: true },
        description: { type: String, default: '' },

        status: {
            type: String,
            enum: ['todo', 'in_progress', 'in_review', 'done'],
            default: 'todo',
        },
        priority: {
            type: String,
            enum: ['low', 'medium', 'high', 'urgent'],
            default: 'medium',
        },

        // AI-generated summary stored after /ai/summarize is called
        aiSummary: { type: String, default: null },

        // S3 object keys — the frontend constructs the full URL from the key
        attachments: [{ type: String }],

        dueDate: { type: Date, default: null },

        // Allow tasks to be grouped into epics/sprints in future
        parentTaskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
        tags: [{ type: String }],
    },
    { timestamps: true }
);

// Compound index for the most common query: all tasks in a workspace
taskSchema.index({ workspaceId: 1, status: 1 });
taskSchema.index({ workspaceId: 1, assigneeId: 1 });
taskSchema.index({ workspaceId: 1, createdAt: -1 });

export default mongoose.model('Task', taskSchema);