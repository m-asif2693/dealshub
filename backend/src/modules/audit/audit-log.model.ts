import { model, Schema, type Types } from 'mongoose';

export const AUDIT_ENTITY_TYPES = [
  'retailer',
  'store',
  'user',
  'category',
  'product',
  'match_review',
  'deal',
  'source',
  'listing_review',
  'brand_alias',
  'flyer',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export const AUDIT_ACTIONS = [
  'retailer.created',
  'retailer.updated',
  'retailer.archived',
  'retailer.restored',
  'retailer.deleted',
  'retailer.logo_uploaded',
  'retailer.logo_removed',
  'store.created',
  'store.updated',
  'store.archived',
  'store.restored',
  'user.created',
  'user.updated',
  'user.password_changed',
  'user.sessions_revoked',
  'category.created',
  'category.updated',
  'category.reordered',
  'category.deleted',
  'category.image_uploaded',
  'category.image_removed',
  'product.created',
  'product.updated',
  'product.archived',
  'product.restored',
  'product.deleted',
  'product.image_uploaded',
  'product.image_removed',
  /** Recorded on the product that was retired; newValue.mergedIntoId names the product kept. */
  'product.merged',
  /** Recorded on the product kept; newValue lists what it received (barcodes, countries, image). */
  'product.merge_received',
  'match_review.resolved',
  'deal.created',
  'deal.updated',
  'deal.approved',
  'deal.rejected',
  'deal.verified',
  'deal.marked_unverified',
  'deal.expired',
  'deal.deleted',
  'source.created',
  'source.updated',
  'source.deleted',
  'source.permission_approved',
  'source.permission_denied',
  'source.permission_revoked',
  'source.enabled',
  'source.disabled',
  'source.run_requested',
  'listing_review.linked',
  'listing_review.product_created',
  'listing_review.ignored',
  'brand_alias.created',
  'brand_alias.deleted',
  'flyer.created',
  'flyer.updated',
  'flyer.published',
  'flyer.withdrawn',
  'flyer.verified',
  'flyer.deleted',
  'flyer.page_added',
  'flyer.page_removed',
  'flyer.pages_reordered',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Append-only record of administrative changes: who did what to which record, with the values
 * before and after. Updates and deletes are blocked at the model level.
 */
export interface AuditLogAttrs {
  /** null for system actions (e.g. the admin bootstrap command). */
  actorUserId: Types.ObjectId | null;
  actorRole: string;
  /** Free-form origin for system actions, e.g. "cli:admin:create". */
  actorLabel: string | null;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: Types.ObjectId;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  requestId: string | null;
  ipAddress: string | null;
  createdAt: Date;
}

export type AuditLogRecord = AuditLogAttrs & { _id: Types.ObjectId };

const auditLogSchema = new Schema<AuditLogAttrs>(
  {
    actorUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, required: true, maxlength: 40 },
    actorLabel: { type: String, default: null, maxlength: 100 },
    action: { type: String, required: true, enum: AUDIT_ACTIONS },
    entityType: { type: String, required: true, enum: AUDIT_ENTITY_TYPES },
    entityId: { type: Schema.Types.ObjectId, required: true },
    previousValue: { type: Schema.Types.Mixed, default: null },
    newValue: { type: Schema.Types.Mixed, default: null },
    requestId: { type: String, default: null, maxlength: 100 },
    ipAddress: { type: String, default: null, maxlength: 64 },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'auditLogs', minimize: false },
);

auditLogSchema.index({ entityType: 1, entityId: 1, createdAt: -1 });
auditLogSchema.index({ actorUserId: 1, createdAt: -1 });
auditLogSchema.index({ createdAt: -1 });

function rejectMutation(): never {
  throw new Error('Audit logs are append-only');
}
auditLogSchema.pre(
  ['updateOne', 'updateMany', 'findOneAndUpdate', 'findOneAndReplace', 'replaceOne', 'deleteOne', 'deleteMany', 'findOneAndDelete'],
  rejectMutation,
);

export const AuditLogModel = model<AuditLogAttrs>('AuditLog', auditLogSchema);
