import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { changeSchema } from "@/lib/vacations/changes";
import { changeVacationDates } from "@/actions/change-vacation-dates";

const mocks = vi.hoisted(() => ({
  recipients: vi.fn(), rpc: vi.fn(), user: vi.fn(), active: vi.fn(), admin: vi.fn(), send: vi.fn(), refresh: vi.fn(),
}));
vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({ auth: { getUser: mocks.user }, rpc: mocks.rpc }),
}));
vi.mock("@/lib/auth/admin-check", () => ({ requireUserActive: mocks.active, requireAdmin: mocks.admin }));
vi.mock("@/lib/notifications/approval-email-recipients", () => ({
  getApprovalEmailRecipients: mocks.recipients,
}));
vi.mock("@/lib/email/dev-email-outbox", () => ({ sendOrCaptureEmail: mocks.send }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.refresh }));

const edit = {
  id: "123e4567-e89b-12d3-a456-426614174111", revision: 0, operation: "edit",
  start: "2028-02-29", finish: "2028-02-29", days: 1,
};
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2028-02-28T15:00:00Z"));
  mocks.recipients.mockResolvedValue({ recipients: ["admin@example.test"] });
  mocks.user.mockResolvedValue({ data: { user: { id: "owner" } } });
  mocks.rpc.mockResolvedValue({ data: { owner: "owner", start: "2028-03-02", finish: "2028-03-02",
    days: 1, newStart: edit.start, newFinish: edit.finish, newDays: 1 } });
});
afterEach(() => { vi.useRealTimers(); });

it("valida un día inclusivo a medianoche en Tokio y periodos entre años", () => {
  expect(changeSchema.safeParse(edit).success).toBe(true);
  expect(changeSchema.safeParse({ ...edit, days: 30, finish: "2029-01-01" }).success).toBe(true);
  for (const patch of [{ start: "2028-02-28" }, { finish: "2028-02-28" }, { finish: "2029-02-29" },
    { days: 0 }, { days: 31 }, { revision: -1 }]) {
    expect(changeSchema.safeParse({ ...edit, ...patch }).success).toBe(false);
  }
});
it("rechaza cuentas inactivas y revisores sin permiso", async () => {
  mocks.active.mockRejectedValueOnce(new Error());
  expect((await changeVacationDates(edit)).error).toBeTruthy();
  mocks.admin.mockRejectedValueOnce(new Error());
  expect((await changeVacationDates({ ...edit, operation: "accept" })).error).toBeTruthy();
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("no envía el periodo del cliente al resolver una propuesta obsoleta", async () => {
  mocks.rpc.mockResolvedValue({ error: { message: "VACATION_CHANGED" } });
  expect((await changeVacationDates({ ...edit, operation: "accept" })).conflict).toBe(true);
  expect(mocks.rpc).toHaveBeenCalledWith("change_vacation_dates", { p_id: edit.id, p_revision: 0, p_operation: "accept" });
  expect(mocks.send).not.toHaveBeenCalled();
});
it("conserva el éxito y refresca el calendario si falla el correo", async () => {
  mocks.send.mockRejectedValue(new Error());
  expect(await changeVacationDates(edit)).toMatchObject({ success: true, warning: expect.any(String) });
  expect(mocks.refresh).toHaveBeenCalledWith("/calendar");
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
});

it("advierte que la propuesta quedó guardada sin destinatarios disponibles", async () => {
  mocks.recipients.mockResolvedValue({ recipients: [] });
  const result = await changeVacationDates({ ...edit, operation: "propose" });
  expect(result).toMatchObject({ success: true, warning: expect.stringMatching(/destinatarios/i) });
  expect(mocks.send).not.toHaveBeenCalled();
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
});

it("no guarda ni notifica sin sesión", async () => {
  mocks.user.mockResolvedValue({ data: { user: null }, error: new Error() });
  expect((await changeVacationDates(edit)).error).toMatch(/sesión/);
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.send).not.toHaveBeenCalled();
});

it.each(["edit", "propose"])("envía %s a los revisores con la versión y el periodo elegidos", async operation => {
  const result = await changeVacationDates({ ...edit, operation, revision: 3, owner: "otro" });
  expect(result).toEqual({ success: true });
  expect(mocks.recipients).toHaveBeenCalledWith(undefined, operation === "propose" ? "owner" : undefined);
  expect(mocks.rpc).toHaveBeenCalledWith("change_vacation_dates", {
    p_id: edit.id, p_revision: 3, p_operation: operation, p_start: edit.start, p_finish: edit.finish, p_days: 1,
  });
  expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({
    to: ["admin@example.test"], triggeredByUserId: "owner",
  }));
  expect(mocks.refresh).toHaveBeenCalledWith("/vacaciones/owner");
});

it.each(["accept", "reject"])("notifica %s al titular que devuelve la base", async operation => {
  vi.stubEnv("EMAIL_TEST_MODE", "false");
  try {
    mocks.rpc.mockResolvedValue({ data: { owner: "staff", email: "staff@example.test" } });
    expect(await changeVacationDates({ ...edit, operation, email: "otro@example.test" })).toEqual({ success: true });
    expect(mocks.admin).toHaveBeenCalledWith("owner");
    expect(mocks.recipients).not.toHaveBeenCalled();
    expect(mocks.send).toHaveBeenCalledWith(expect.objectContaining({ to: "staff@example.test" }));
  } finally {
    vi.unstubAllEnvs();
  }
});
