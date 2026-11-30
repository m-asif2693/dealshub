import { model, Schema, type Types } from 'mongoose';

export const SESSION_REVOKE_REASONS = [
  'logout',
  'logout_all',
  'password_changed',
  'reuse_detected',
  'account_suspended',
] as const;
export type SessionRevokeReason = (typeof SESSION_REVOKE_REASONS)[number];

/**
 * One sign-in session (a refresh-token "family"). The refresh token rotates on every use:
 * only SHA-256 hashes of the current and the immediately previous token are stored, which is
 * enough to detect a stolen token being replayed (reuse => the whole session is revoked).
 * Access tokens carry the session id, so revoking a session takes effect immediately.
 */
export interface SessionAttrs {
  userId: Types.ObjectId;
  refreshTokenHash: string;
  previousRefreshTokenHash: string | null;
  rotatedAt: Date | null;
  /** Absolute end of the session. MongoDB's TTL monitor deletes the document afterwards. */
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: SessionRevokeReason | null;
  lastUsedAt: Date;
  userAgent: string | null;
  ipAddress: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type SessionRecord = SessionAttrs & { _id: Types.ObjectId };

const sessionSchema = new Schema<SessionAttrs>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    refreshTokenHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    previousRefreshTokenHash: { type: String, default: null, match: /^[a-f0-9]{64}$/ },
    rotatedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
    // Enum validators are skipped for null, so null means "not revoked".
    revokedReason: { type: String, enum: SESSION_REVOKE_REASONS, default: null },
    lastUsedAt: { type: Date, required: true },
    userAgent: { type: String, default: null, maxlength: 256 },
    ipAddress: { type: String, default: null, maxlength: 64 },
  },
  { timestamps: true, collection: 'sessions' },
);

sessionSchema.index({ refreshTokenHash: 1 }, { unique: true });
sessionSchema.index({ previousRefreshTokenHash: 1 });
sessionSchema.index({ userId: 1, revokedAt: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const SessionModel = model<SessionAttrs>('Session', sessionSchema);
