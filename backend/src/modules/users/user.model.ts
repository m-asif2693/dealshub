import { model, Schema, type Types } from 'mongoose';

/**
 * Roles, lowest to highest privilege.
 *  - user:          a shopper (public accounts arrive in Phase 7)
 *  - data_reviewer: reviews deals and product matches; read-only access to retailers/stores
 *  - admin:         manages retailers, stores, catalogue and sources
 *  - super_admin:   everything, including users, roles and locations
 */
export const USER_ROLES = ['user', 'data_reviewer', 'admin', 'super_admin'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Roles allowed into the admin dashboard. */
export const STAFF_ROLES = ['data_reviewer', 'admin', 'super_admin'] as const satisfies readonly UserRole[];

export const USER_STATUSES = ['active', 'suspended'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

/** A shopper's preferred location (spec 20): where prices, lists and tracking apply by default. */
export interface UserLocation {
  countryId: Types.ObjectId;
  regionId: Types.ObjectId;
  cityId: Types.ObjectId;
  /** Normalised; optional (never required to use DealsHub). */
  postalCode: string | null;
}

export interface UserAttrs {
  name: string;
  /** Lower-cased and trimmed; unique. */
  email: string;
  /** argon2id hash. Never selected unless explicitly requested. */
  passwordHash: string | null;
  role: UserRole;
  status: UserStatus;
  passwordChangedAt: Date | null;
  /** Consecutive failed sign-ins; reset on success. */
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  location: UserLocation | null;
  /** Set when the address was confirmed (e.g. by Google); not required to use an account. */
  emailVerifiedAt: Date | null;
  /** Google account id ("sub") once the account signed in with Google. */
  googleSubject: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type UserRecord = UserAttrs & { _id: Types.ObjectId };

/** Deliberately simple; full validation happens in the request schemas (zod). */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const userSchema = new Schema<UserAttrs>(
  {
    name: { type: String, required: true, trim: true, minlength: 1, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254, match: EMAIL_PATTERN },
    passwordHash: { type: String, default: null, select: false },
    role: { type: String, required: true, enum: USER_ROLES, default: 'user' },
    status: { type: String, required: true, enum: USER_STATUSES, default: 'active' },
    passwordChangedAt: { type: Date, default: null },
    failedLoginAttempts: { type: Number, required: true, default: 0, min: 0 },
    lockedUntil: { type: Date, default: null },
    lastLoginAt: { type: Date, default: null },
    location: {
      type: new Schema<UserLocation>(
        {
          countryId: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
          regionId: { type: Schema.Types.ObjectId, ref: 'Region', required: true },
          cityId: { type: Schema.Types.ObjectId, ref: 'City', required: true },
          postalCode: { type: String, default: null, maxlength: 10 },
        },
        { _id: false },
      ),
      default: null,
    },
    emailVerifiedAt: { type: Date, default: null },
    googleSubject: { type: String, default: null, maxlength: 255 },
  },
  { timestamps: true, collection: 'users' },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ role: 1, status: 1 });
userSchema.index({ googleSubject: 1 }, { unique: true, partialFilterExpression: { googleSubject: { $type: 'string' } }, name: 'googleSubject_unique' });

export const UserModel = model<UserAttrs>('User', userSchema);
