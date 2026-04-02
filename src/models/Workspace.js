/**
 * models/Workspace.js
 */
import mongoose, { Schema } from 'mongoose';

const workspaceSchema = new Schema(
    {
        name: { type: String, required: true, trim: true },
        slug: { type: String, required: true, unique: true, lowercase: true },
        ownerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
        plan: { type: String, enum: ['free', 'pro', 'enterprise'], default: 'free' },
        memberCount: { type: Number, default: 1 },
        logoUrl: { type: String },
    },
    { timestamps: true }
);

workspaceSchema.index({ slug: 1 });
workspaceSchema.index({ ownerId: 1 });

export default mongoose.model('Workspace', workspaceSchema);
