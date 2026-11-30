import { trusted, type Types } from 'mongoose';
import { type UserAttrs, UserModel, type UserRecord } from './user.model';

export type UserWithPassword = UserRecord & { passwordHash: string | null };

export class UserRepository {
  findById(id: Types.ObjectId | string): Promise<UserRecord | null> {
    return UserModel.findById(id).lean<UserRecord>().exec();
  }

  findByIds(ids: readonly Types.ObjectId[]): Promise<UserRecord[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return UserModel.find({ _id: trusted({ $in: ids }) }).lean<UserRecord[]>().exec();
  }

  findByEmail(email: string): Promise<UserRecord | null> {
    return UserModel.findOne({ email: email.trim().toLowerCase() }).lean<UserRecord>().exec();
  }

  /** The only read that returns the password hash (sign-in and password changes). */
  findByEmailWithPassword(email: string): Promise<UserWithPassword | null> {
    return UserModel.findOne({ email: email.trim().toLowerCase() }).select('+passwordHash').lean<UserWithPassword>().exec();
  }

  findByIdWithPassword(id: Types.ObjectId | string): Promise<UserWithPassword | null> {
    return UserModel.findById(id).select('+passwordHash').lean<UserWithPassword>().exec();
  }

  async create(
    attrs: Pick<UserAttrs, 'name' | 'email' | 'passwordHash' | 'role'> & Partial<Pick<UserAttrs, 'location' | 'emailVerifiedAt' | 'googleSubject'>>,
  ): Promise<UserRecord> {
    const created = await UserModel.create({ ...attrs, status: 'active', passwordChangedAt: attrs.passwordHash ? new Date() : null });
    return created.toObject<UserRecord>();
  }

  findByGoogleSubject(subject: string): Promise<UserRecord | null> {
    return UserModel.findOne({ googleSubject: subject }).lean<UserRecord>().exec();
  }

  async deleteById(id: Types.ObjectId): Promise<boolean> {
    const result = await UserModel.deleteOne({ _id: id }).exec();
    return result.deletedCount === 1;
  }

  updateById(id: Types.ObjectId | string, update: Partial<UserAttrs>): Promise<UserRecord | null> {
    return UserModel.findByIdAndUpdate(id, { $set: update }, { returnDocument: 'after', runValidators: true })
      .lean<UserRecord>()
      .exec();
  }

  /** Atomically counts a failed sign-in and returns the new count. */
  async incrementFailedLogins(id: Types.ObjectId): Promise<number> {
    const updated = await UserModel.findByIdAndUpdate(id, { $inc: { failedLoginAttempts: 1 } }, { returnDocument: 'after' })
      .select('failedLoginAttempts')
      .lean<Pick<UserRecord, 'failedLoginAttempts'>>()
      .exec();
    return updated?.failedLoginAttempts ?? 0;
  }

  async recordSuccessfulLogin(id: Types.ObjectId, at: Date): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $set: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: at } }).exec();
  }

  async lock(id: Types.ObjectId, until: Date): Promise<void> {
    await UserModel.updateOne({ _id: id }, { $set: { lockedUntil: until, failedLoginAttempts: 0 } }).exec();
  }
}

export const userRepository = new UserRepository();
