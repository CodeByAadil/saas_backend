/**
 * models/User.js
 */
import mongoose, { Schema } from 'mongoose';

const userSchema = new Schema(
    {
        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, unique: true, lowercase: true, trim: true },
        passwordHash: { type: String, select: false },  // excluded by default
        googleId: { type: String, sparse: true },   // null for email-only accounts
        avatarUrl: { type: String },
        workspaceIds: [{ type: Schema.Types.ObjectId, ref: 'Workspace' }],
    },
    { timestamps: true }
);

// Prevent accidental password hash leakage in JSON responses
userSchema.methods.toJSON = function () {
    const obj = this.toObject();
    delete obj.passwordHash;
    delete obj.__v;
    return obj;
};

export default mongoose.model('User', userSchema);