import type {Prisma} from '@prisma/client';
import {prisma} from '../prisma';

/**
 * Reading the audit log (spec §12.4 `/sa/audit`).
 *
 * Writing it lives in `lib/audit.ts`; this is the super admin's view of what
 * was written. Filters by who, what and when, because the questions asked of
 * an audit log are always one of those three.
 *
 * Rows are never edited or deleted here, and there is no route that does. An
 * audit log somebody can tidy is not one.
 */

export interface AuditRow {
  id: string;
  at: Date;
  action: string;
  entity: string;
  entityId: string | null;
  ip: string | null;
  actor: {id: string; name: string; loginId: string} | null;
}

export interface AuditFilters {
  actorId?: string;
  entity?: string;
  action?: string;
  from?: Date;
  to?: Date;
}

export interface AuditPage {
  rows: AuditRow[];
  total: number;
  entities: string[];
  actions: string[];
}

const PAGE = 200;

export function auditWhere(filters: AuditFilters): Prisma.AuditLogWhereInput {
  return {
    ...(filters.actorId ? {actorId: filters.actorId} : {}),
    ...(filters.entity ? {entity: filters.entity} : {}),
    ...(filters.action ? {action: filters.action} : {}),
    ...(filters.from || filters.to
      ? {
          at: {
            ...(filters.from ? {gte: filters.from} : {}),
            ...(filters.to ? {lte: filters.to} : {}),
          },
        }
      : {}),
  };
}

export async function auditPage(filters: AuditFilters = {}, take = PAGE): Promise<AuditPage> {
  const where = auditWhere(filters);

  const [rows, total, entityGroups, actionGroups] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: {at: 'desc'},
      take,
      select: {
        id: true,
        at: true,
        action: true,
        entity: true,
        entityId: true,
        ip: true,
        actorId: true,
      },
    }),
    prisma.auditLog.count({where}),
    prisma.auditLog.groupBy({by: ['entity'], _count: {_all: true}, orderBy: {entity: 'asc'}}),
    prisma.auditLog.groupBy({by: ['action'], _count: {_all: true}, orderBy: {action: 'asc'}}),
  ]);

  const actorIds = [...new Set(rows.map((row) => row.actorId).filter((id): id is string => !!id))];
  const actors = await prisma.user.findMany({
    where: {id: {in: actorIds}},
    select: {
      id: true,
      loginId: true,
      student: {select: {fullName: true}},
      faculty: {select: {name: true}},
    },
  });
  const byId = new Map(
    actors.map((actor) => [
      actor.id,
      {
        id: actor.id,
        loginId: actor.loginId,
        name: actor.faculty?.name ?? actor.student?.fullName ?? actor.loginId,
      },
    ]),
  );

  return {
    rows: rows.map((row) => ({
      id: row.id,
      at: row.at,
      action: row.action,
      entity: row.entity,
      entityId: row.entityId,
      ip: row.ip,
      actor: row.actorId ? (byId.get(row.actorId) ?? null) : null,
    })),
    total,
    entities: entityGroups.map((group) => group.entity),
    actions: actionGroups.map((group) => group.action),
  };
}

/**
 * The same rows as CSV (spec §12.4).
 *
 * `before` and `after` are left out on purpose. They hold whatever the
 * audited change touched — a student's mobile number, a parent's name — and
 * a CSV is the format most likely to be mailed around. What the export
 * carries is who did what to which record, which is what an audit answers.
 */
export function auditCsv(rows: readonly AuditRow[]): string {
  const header = ['At', 'Actor', 'Login ID', 'Action', 'Entity', 'Entity ID', 'IP'];
  const lines = [header.map(csvCell).join(',')];

  for (const row of rows) {
    lines.push(
      [
        row.at.toISOString(),
        row.actor?.name ?? '',
        row.actor?.loginId ?? '',
        row.action,
        row.entity,
        row.entityId ?? '',
        row.ip ?? '',
      ]
        .map(csvCell)
        .join(','),
    );
  }

  return `${lines.join('\r\n')}\r\n`;
}

/**
 * Quotes a CSV cell, and defuses the formula-injection trick where a cell
 * starting `=`, `+`, `-` or `@` runs as a formula when the file is opened.
 */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
