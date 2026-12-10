import { Db } from "./db";

export async function audit(
  db: Db,
  a: { userId?: number | null; action: string; entity: string; entityId?: string | number | null; unitId?: number | null; data?: unknown; ip?: string | null },
) {
  await db.query(
    `insert into audit_log(user_id, action, entity, entity_id, unit_id, data, ip) values ($1,$2,$3,$4,$5,$6,$7)`,
    [a.userId ?? null, a.action, a.entity, a.entityId != null ? String(a.entityId) : null, a.unitId ?? null, a.data === undefined ? null : JSON.stringify(a.data), a.ip ?? null],
  );
}
