import { trusted, type Types } from 'mongoose';
import { type SessionAttrs, SessionModel, type SessionRecord, type SessionRevokeReason } from './session.model';

export class SessionRepository {
  async create(
    attrs: Pick<SessionAttrs, 'userId' | 'refreshTokenHash' | 'expiresAt' | 'userAgent' | 'ipAddress'>,
    now: Date,
  ): Promise<SessionRecord> {
    const created = await SessionModel.create({ ...attrs, lastUsedAt: now });
    return created.toObject<SessionRecord>();
  }

  findById(id: Types.ObjectId | string): Promise<SessionRecord | null> {
    return SessionModel.findById(id).lean<SessionRecord>().exec();
  }

  findByRefreshTokenHash(hash: string): Promise<SessionRecord | null> {
    return SessionModel.findOne({ refreshTokenHash: hash }).lean<SessionRecord>().exec();
  }

  findByPreviousRefreshTokenHash(hash: string): Promise<SessionRecord | null> {
    return SessionModel.findOne({ previousRefreshTokenHash: hash }).lean<SessionRecord>().exec();
  }

  /**
   * Rotates the refresh token only if `currentHash` is still the session's current token and the
   * session is still active, so two concurrent refreshes cannot both rotate it.
   */
  rotate(
    id: Types.ObjectId,
    currentHash: string,
    nextHash: string,
    now: Date,
    client: { userAgent: string | null; ipAddress: string | null },
  ): Promise<SessionRecord | null> {
    return SessionModel.findOneAndUpdate(
      { _id: id, refreshTokenHash: currentHash, revokedAt: null },
      {
        $set: {
          refreshTokenHash: nextHash,
          previousRefreshTokenHash: currentHash,
          rotatedAt: now,
          lastUsedAt: now,
          userAgent: client.userAgent,
          ipAddress: client.ipAddress,
        },
      },
      { returnDocument: 'after' },
    )
      .lean<SessionRecord>()
      .exec();
  }

  async touch(id: Types.ObjectId, now: Date): Promise<void> {
    await SessionModel.updateOne({ _id: id }, { $set: { lastUsedAt: now } }).exec();
  }

  async revoke(id: Types.ObjectId, reason: SessionRevokeReason, now: Date): Promise<boolean> {
    const result = await SessionModel.updateOne(
      { _id: id, revokedAt: null },
      { $set: { revokedAt: now, revokedReason: reason } },
    ).exec();
    return result.modifiedCount > 0;
  }

  /** Revokes every active session of a user, optionally keeping one (e.g. the current one). */
  async revokeAllForUser(
    userId: Types.ObjectId,
    reason: SessionRevokeReason,
    now: Date,
    exceptSessionId?: Types.ObjectId,
  ): Promise<number> {
    const filter: Record<string, unknown> = { userId, revokedAt: null };
    if (exceptSessionId) filter._id = trusted({ $ne: exceptSessionId });
    const result = await SessionModel.updateMany(filter, { $set: { revokedAt: now, revokedReason: reason } }).exec();
    return result.modifiedCount;
  }
}

export const sessionRepository = new SessionRepository();
