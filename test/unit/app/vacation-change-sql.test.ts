import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = readFileSync("supabase/migrations/20261228030241_vacation_change_history.sql", "utf8");
it("restringe el historial privado al titular activo o administrador activo", () => {
  expect(sql).toContain("private.is_active_ready_user()");
  expect(sql).toContain("v.id_user = p_owner_id");
  expect(sql).toContain("v.id_user = auth.uid() or private.is_active_admin()");
  expect(sql).toContain("revoke all on function private.vacation_change_history(uuid)");
  expect(sql).toContain("from public, anon");
});
it("reutiliza las propuestas autorizadas y aplica la elegibilidad del listado", () => {
  expect(sql).toContain("from public.pending_vacation_changes()");
  expect(sql).toContain("u.is_active is true and u.is_diplomatic is false");
  expect(sql).toContain("u.provisioning_status = 'ready'");
});
