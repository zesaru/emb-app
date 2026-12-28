import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Static contracts for this migration. The local vacations E2E exercises the RPCs in PostgreSQL.
function normalize(sql: string) {
  return sql.replace(/--[^\n]*/g, "").replace(/\s+/g, " ").replace(/\s*([,=+()<>-])\s*/g, "$1");
}

const sql = normalize(readFileSync(
  "supabase/migrations/20261228030132_vacation_cancellation_revision_and_legacy_balance.sql",
  "utf8",
));

function definition(name: string) {
  const start = Math.max(
    sql.indexOf(`create function ${name}(`),
    sql.indexOf(`create or replace function ${name}(`),
  );
  return start < 0 ? "" : sql.slice(start, sql.indexOf("$$;", start));
}

function expectInOrder(source: string, ...clauses: string[]) {
  let offset = 0;
  for (const clause of clauses) {
    const fragment = normalize(clause);
    const index = source.indexOf(fragment, offset);
    expect(index, `Falta la cláusula o está fuera de orden «${clause}»`).toBeGreaterThanOrEqual(0);
    offset = index + fragment.length;
  }
}

const approval = definition("private.approve_vacation_with_grants");
const owner = definition("private.cancel_own_vacation");
const forced = definition("private.super_admin_force_cancel_vacation");

describe("contratos SQL de aprobación y cancelación de vacaciones", () => {
  it("mantiene el vencimiento inclusivo en Tokio y el rechazo por saldo insuficiente", () => {
    expectInOrder(approval,
      "at time zone 'Asia/Tokyo'",
      "if not private.is_active_admin()",
      "from public.vacations where id = p_vacation_id for update",
      "v.revision is distinct from p_revision",
      "granted_on <= today and expires_on >= today",
      "order by expires_on, granted_on, id for update",
      "raise exception 'INSUFFICIENT_GRANT_BALANCE'",
    );
  });

  it("reintegra cada concesión hasta su tope antes de retirar los consumos", () => {
    expectInOrder(forced,
      "where c.vacation_id = v.id",
      "order by g.expires_on, g.granted_on, g.id for update",
      "least(days_granted, days_remaining + consumption.days_used)",
      "where id = consumption.grant_id",
      "delete from public.vacation_grant_consumptions where vacation_id = v.id",
    );
  });

  it.each([
    ["cancel_own_vacation", "p_vacation_id", owner],
    ["super_admin_force_cancel_vacation", "p_id", forced],
  ])("%s elimina la firma anterior y verifica la revisión bajo bloqueo", (name, id, body) => {
    expectInOrder(sql, `drop function public.${name}(uuid);`);
    expectInOrder(definition(`public.${name}`), `(${id} uuid, p_revision integer) returns void`);
    expectInOrder(body,
      "if not private.is_active_ready_user()",
      `from public.vacations where id = ${id} for update;`,
      "if v.cancelled_at is not null then raise exception 'ALREADY_CANCELLED'",
      "if v.revision is distinct from p_revision then raise exception 'VACATION_CHANGED'",
      "cancelled_at = now(), cancelled_by = auth.uid(), revision = revision + 1",
    );
  });

  it("separa el permiso del titular pendiente del permiso de superadministrador", () => {
    expectInOrder(owner,
      "v.id_user is distinct from auth.uid()",
      "v.approve_request is true or v.approved_date is not null or v.approvedby is not null",
      "raise exception 'ALREADY_APPROVED'",
    );
    expect(owner).not.toMatch(/update public\.(users|vacation_grants)/);
    expectInOrder(forced, "id = auth.uid() and role = 'super_admin'", "raise exception 'NOT_AUTHORIZED'");
  });

  it("registra una sola vez el descuento heredado en un registro privado", () => {
    expectInOrder(sql,
      "create table private.vacation_legacy_consumptions (vacation_id uuid primary key",
      "alter table private.vacation_legacy_consumptions enable row level security",
      "revoke all on private.vacation_legacy_consumptions from public, anon, authenticated",
    );
    expectInOrder(approval,
      "exists (select from private.vacation_legacy_consumptions where vacation_id = v.id)",
      "raise exception 'VACATION_ALREADY_CONSUMED'",
      "elsif p_allow_legacy_fallback and legacy >= v.days then",
      "update public.users set num_vacations = legacy - v.days where id = v.id_user",
      "insert into private.vacation_legacy_consumptions (vacation_id, user_id, days_used)",
      "values (v.id, v.id_user, v.days)",
      "used_grant_balance := false",
    );
    expect(sql.match(/insert into private\.vacation_legacy_consumptions/g)).toHaveLength(1);
  });

  it("reintegra solo descuentos registrados y todavía sin devolver", () => {
    expectInOrder(forced,
      "raise exception 'VACATION_CHANGED'",
      "update private.vacation_legacy_consumptions set restored_at = now()",
      "where vacation_id = v.id and restored_at is null",
      "returning user_id, days_used into debit; if found then",
      "set num_vacations = coalesce(num_vacations, 0) + debit.days_used where id = debit.user_id",
    );
    expect(forced).not.toContain("v.days");
  });

  it.each([
    ["approve_vacation_with_grants", "uuid,uuid,integer,integer,boolean"],
    ["cancel_own_vacation", "uuid,integer"],
    ["super_admin_force_cancel_vacation", "uuid,integer"],
  ])("%s reserva la ejecución a usuarios autenticados y aísla los privilegios", (name, args) => {
    expectInOrder(definition(`public.${name}`), "security invoker set search_path = ''", `private.${name}(`);
    expectInOrder(definition(`private.${name}`), "security definer set search_path = ''");
    const signatures = [`public.${name}(${args})`, `private.${name}(${args})`];
    expectInOrder(sql,
      "revoke all on function", ...signatures, "from public, anon, service_role",
      "grant execute on function", ...signatures, "to authenticated",
    );
  });
});
