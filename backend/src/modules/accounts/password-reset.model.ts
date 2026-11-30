import { model, Schema, type Types } from 'mongoose';

/**
 * A password-reset request (spec 20). Only the SHA-256 hash of the emailed token is stored; a
 * token works once and expires after PASSWORD_RESET_TTL_MINUTES. MongoDB deletes the document a
 * day after it expired.
 */
export interface PasswordResetAttrs {
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
  requestedIp: string | null;
  createdAt: Date;
}

export type PasswordResetRecord = PasswordResetAttrs & { _id: Types.ObjectId };

const passwordResetSchema = new Schema<PasswordResetAttrs>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    tokenHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
    requestedIp: { type: String, default: null, maxlength: 64 },
    createdAt: { type: Date, required: true },
  },
  { collection: 'passwordResets' },
);

passwordResetSchema.index({ tokenHash: 1 }, { unique: true });
passwordResetSchema.index({ userId: 1, createdAt: -1 });
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 3600, name: 'expiresAt_ttl' });

export const PasswordResetModel = model<PasswordResetAttrs>('PasswordReset', passwordResetSchema);
