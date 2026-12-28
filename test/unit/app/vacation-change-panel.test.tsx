import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { VacationChanges } from "@/app/(dashboard)/_components/vacation-changes";
import { ChangeDatesButton } from "@/app/(dashboard)/_components/change-dates-button";

const db = vi.hoisted(() => {
  const query = () => ({
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    gte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), range: vi.fn(),
  });
  return { rpc: vi.fn(), pending: query(), periods: query(), history: query() };
});
vi.mock("@/utils/supabase/server", () => ({
  createClient: async () => ({ rpc: db.rpc, from: () => db.periods }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/actions/change-vacation-dates", () => ({ changeVacationDates: vi.fn() }));
const row = { id: "v", id_user: "me", revision: 0, start: "2098-12-30", finish: "2098-12-31", days: 2, approve_request: false };
const panel = (owner?: string) => VacationChanges({ viewer: "me", owner, children: <ChangeDatesButton row={row} /> });

beforeEach(() => {
  vi.clearAllMocks();
  db.rpc.mockImplementation((name) => name === "vacation_change_history" ? db.history : db.pending);
  for (const query of [db.pending, db.periods, db.history]) query.range.mockResolvedValue({ data: [], error: null });
  Object.assign(db.pending, { data: [], error: null });
});

it("limita el panel del listado al personal activo no diplomático", async () => {
  await panel();
  expect(db.rpc).toHaveBeenCalledWith("pending_active_vacation_changes", { p_staff_only: true });
  expect(db.rpc).toHaveBeenCalledOnce();
});

it("permite retirar la propuesta propia en el historial incluso para personal diplomático", async () => {
  db.pending.range.mockResolvedValueOnce({ data: [{ id: "v", owner_id: "me", revision: 1,
    person: "Ada", days: 2, start_date: row.start, finish_date: row.finish,
    new_start: "2099-01-01", new_finish: "2099-01-02" }] });
  render(await panel("me"));
  expect(db.rpc).toHaveBeenCalledWith("pending_active_vacation_changes", { p_staff_only: false });
  expect(db.pending.eq).toHaveBeenCalledWith("owner_id", "me");
  expect(screen.getByRole("button", { name: "Retirar propuesta" })).toBeVisible();
  expect(screen.queryByText("Aprobar cambio")).toBeNull();
  expect(screen.queryByText("Cambiar fechas")).toBeNull();
});

it("muestra decisiones con su actor, fecha de Tokio, días y propuesta sin confundirla con un cambio aplicado", async () => {
  db.history.range.mockResolvedValueOnce({ data: [{ vacation_id: "v", revision: 2, operation: "reject",
    actor_name: "Ana", changed_at: "2026-12-31T15:00:00Z", old_start: row.start, old_finish: row.finish,
    old_days: 2, new_days: 2, new_start: "2099-01-01", new_finish: "2099-01-02" }] });
  render(await panel("other"));
  expect(db.rpc).toHaveBeenCalledWith("vacation_change_history", { p_owner_id: "other" });
  expect(db.periods.select).not.toHaveBeenCalled();
  expect(screen.getByRole("heading", { name: "Historial de cambios de fechas" })).toBeVisible();
  expect(screen.getByText("Cambio rechazado")).toBeVisible();
  expect(screen.getByText(/Ana/)).toBeVisible();
  expect(screen.getByText(/01\/01\/2027 00:00/)).toBeVisible();
  expect(screen.getByText(/30\/12\/2098 – 31\/12\/2098 · 2 días/)).toBeVisible();
  expect(screen.getByText(/01\/01\/2099 – 02\/01\/2099 · 2 días/)).toBeVisible();
  expect(screen.getByText("Propuesta")).toBeVisible();
});

it("propaga el error de historial sin inventar una lista vacía", async () => {
  db.history.range.mockResolvedValueOnce({ data: null, error: {} });
  await expect(panel("me")).rejects.toThrow(/historial/);
});

it.each([false, true])("avisa de coincidencia inclusiva fuera del primer lote sin bloquear (aprobada %s)", async (approved) => {
  db.periods.range.mockResolvedValueOnce({ data: Array(1000).fill(row) })
    .mockResolvedValueOnce({ data: [{ id: "other", start: "2099-01-01", finish: "2099-01-03" }] });
  render(await VacationChanges({ viewer: "me", children: <ChangeDatesButton row={{ ...row, approve_request: approved }} /> }));
  expect(db.periods.eq).toHaveBeenCalledWith("id_user", "me");
  expect(db.periods.is).toHaveBeenCalledWith("cancelled_at", null);
  expect(db.periods.range).toHaveBeenLastCalledWith(1000, 1999);
  fireEvent.click(screen.getByText(approved ? "Proponer cambio" : "Cambiar fechas"));
  expect(screen.queryByText(/coinciden con otra solicitud/)).toBeNull();
  fireEvent.change(screen.getByLabelText("Fin inclusive"), { target: { value: "2099-01-01" } });
  expect(screen.getByText(/coinciden con otra solicitud/)).toBeVisible();
  fireEvent.click(screen.getByRole("checkbox"));
  expect(screen.getByRole("button", { name: approved ? "Enviar propuesta" : "Guardar cambios" })).toBeEnabled();
  fireEvent.change(screen.getByLabelText("Fin inclusive"), { target: { value: "2098-12-31" } });
  expect(screen.queryByText(/coinciden con otra solicitud/)).toBeNull();
});

it("informa el fallo del segundo lote sin silenciarlo ni bloquear la edición", async () => {
  db.periods.range.mockResolvedValueOnce({ data: Array(1000).fill(row) })
    .mockResolvedValueOnce({ data: null, error: {} });
  render(await panel());
  fireEvent.click(screen.getByText("Cambiar fechas"));
  fireEvent.change(screen.getByLabelText("Fin inclusive"), { target: { value: "2099-01-01" } });
  expect(screen.getByRole("status")).toHaveTextContent("No se pudieron comprobar las coincidencias");
  expect(screen.getByRole("button", { name: "Guardar cambios" })).toBeEnabled();
});

it("no presenta una cola parcial si falla un lote de propuestas", async () => {
  db.pending.range.mockResolvedValueOnce({ data: Array(1000).fill(row) })
    .mockResolvedValueOnce({ data: null, error: {} });
  await expect(panel()).rejects.toThrow(/propuestas/);
});

it.each([
  ["propose", "Cambio propuesto", "Propuesta"], ["withdraw", "Propuesta retirada", "Propuesta"],
  ["edit", "Fechas actualizadas", "Nuevo periodo"], ["accept", "Cambio aprobado", "Nuevo periodo"],
])("distingue la operación %s y el significado de las fechas", async (operation, title, label) => {
  db.history.range.mockResolvedValueOnce({ data: [{ vacation_id: "v", revision: 1, operation,
    actor_name: "Ana", changed_at: "2026-12-31T15:00:00Z", old_start: row.start, old_finish: row.finish,
    old_days: 2, new_days: 1, new_start: "2099-01-01", new_finish: "2099-01-01" }] });
  render(await panel("me"));
  expect(screen.getByRole("heading", { name: title })).toBeVisible();
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.getByText("01/01/2099 · 1 día")).toBeVisible();
});
