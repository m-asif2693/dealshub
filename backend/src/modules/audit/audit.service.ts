import { Types } from 'mongoose';
import { logger } from '../../config/logger';
import { diffSnapshots, type Snapshot } from '../../utils/diff';
import { buildPaginationMeta, type PaginationMeta, type PaginationQuery, toSkipLimit } from '../../utils/pagination';
import { type UserRepository, userRepository } from '../users/user.repository';
import type { ActorContext } from './actor';
import {
  type AuditAction,
  type AuditEntityType,
  AuditLogModel,
  type AuditLogRecord,
} from './audit-log.model';

export interface AuditEntry {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: Types.ObjectId | string;
  /** Snapshot before the change (null for creations). */
  previous?: Snapshot | null;
  /** Snapshot after the change (null for deletions). */
  next?: Snapshot | null;
}

export interface AuditLogDto {
  id: string;
  action: AuditAction;
  entityType: AuditEntityType;
  entityId: string;
  actor: { id: string | null; name: string | null; email: string | null; role: string; label: string | null };
  previousValue: Snapshot | null;
  newValue: Snapshot | null;
  requestId: string | null;
  createdAt: string;
}

export interface AuditLogFilter {
  entityType?: AuditEntityType | undefined;
  entityId?: string | undefined;
  actorUserId?: string | undefined;
}

export class AuditService {
  constructor(private readonly users: UserRepository = userRepository) {}

  /**
   * Records an administrative change. For updates only the fields that changed are kept, as
   * previous/new pairs (plus the record's `name`, which labels the entry). Updates that changed
   * nothing are not recorded.
   *
   * The change itself has already been committed when this runs (MongoDB transactions need a
   * replica set, which local development does not have). A failed audit write is therefore
   * logged with the full entry instead of failing a request whose change succeeded.
   */
  async record(actor: ActorContext, entry: AuditEntry): Promise<void> {
    let previousValue = entry.previous ?? null;
    let newValue = entry.next ?? null;
    if (previousValue && newValue) {
      const diff = diffSnapshots(previousValue, newValue);
      if (!diff) return;
      // The record's name labels the entry in activity feeds even when it did not change.
      const label = typeof newValue.name === 'string' ? newValue.name : typeof previousValue.name === 'string' ? previousValue.name : null;
      previousValue = label !== null && !('name' in diff.previous) ? { name: label, ...diff.previous } : diff.previous;
      newValue = label !== null && !('name' in diff.next) ? { name: label, ...diff.next } : diff.next;
    }

    const document = {
      actorUserId: actor.userId ? new Types.ObjectId(actor.userId) : null,
      actorRole: actor.role,
      actorLabel: actor.label,
      action: entry.action,
      entityType: entry.entityType,
      entityId: new Types.ObjectId(entry.entityId),
      previousValue,
      newValue,
      requestId: actor.requestId,
      ipAddress: actor.ipAddress,
    };
    try {
      await AuditLogModel.create(document);
    } catch (err) {
      logger.error({ err, audit: document }, 'Failed to write audit log entry');
    }
  }

  async list(filter: AuditLogFilter, pagination: PaginationQuery): Promise<{ items: AuditLogDto[]; meta: PaginationMeta }> {
    const query: Record<string, unknown> = {};
    if (filter.entityType) query.entityType = filter.entityType;
    if (filter.entityId) query.entityId = new Types.ObjectId(filter.entityId);
    if (filter.actorUserId) query.actorUserId = new Types.ObjectId(filter.actorUserId);

    const { skip, limit } = toSkipLimit(pagination);
    const [records, total] = await Promise.all([
      AuditLogModel.find(query).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean<AuditLogRecord[]>().exec(),
      AuditLogModel.countDocuments(query).exec(),
    ]);
    return { items: await this.toDtos(records), meta: buildPaginationMeta(pagination.page, pagination.pageSize, total) };
  }

  async recent(limit: number): Promise<AuditLogDto[]> {
    const records = await AuditLogModel.find({}).sort({ createdAt: -1, _id: -1 }).limit(limit).lean<AuditLogRecord[]>().exec();
    return this.toDtos(records);
  }

  private async toDtos(records: AuditLogRecord[]): Promise<AuditLogDto[]> {
    const actorIds = [...new Set(records.map((r) => r.actorUserId?.toString()).filter((id): id is string => !!id))];
    const actors = await this.users.findByIds(actorIds.map((id) => new Types.ObjectId(id)));
    const actorsById = new Map(actors.map((user) => [user._id.toString(), user]));

    return records.map((record) => {
      const actorId = record.actorUserId?.toString() ?? null;
      const actorUser = actorId ? actorsById.get(actorId) : undefined;
      return {
        id: record._id.toString(),
        action: record.action,
        entityType: record.entityType,
        entityId: record.entityId.toString(),
        actor: {
          id: actorId,
          name: actorUser?.name ?? null,
          email: actorUser?.email ?? null,
          role: record.actorRole,
          label: record.actorLabel,
        },
        previousValue: record.previousValue,
        newValue: record.newValue,
        requestId: record.requestId,
        createdAt: record.createdAt.toISOString(),
      };
    });
  }
}

export const auditService = new AuditService();
