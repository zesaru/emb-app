import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
const pendingChanges = vi.fn();
vi.mock("next/link", () => ({ default: (props: React.ComponentProps<"a">) => <a {...props} /> }));

vi.mock("@/app/(dashboard)/_components/vacation-changes", () => ({ getPendingVacationChanges: () => pendingChanges() }));
vi.mock("@/actions/change-vacation-dates", () => ({ changeVacationDates: vi.fn() }));
const getUser = vi.fn();
const profile = vi.fn();
const requests = vi.fn();
const rests = vi.fn();
const vacations = vi.fn();
const summary = vi.fn();
vi.mock("@/lib/auth/request-user", () => ({
  getRequestUser: () => getUser(),
  getRequestUserProfile: async () => ({ data: (await profile())?.[0], error: null }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), redirect: (path: string) => { throw new Error(`REDIRECT:${path}`); } }));
vi.mock("@/actions/getCompensatoriosNoApproved", () => ({ default: () => requests() }));
vi.mock("@/actions/getCompensatoriosHourNoapproved", () => ({ default: () => rests() }));
vi.mock("@/actions/getVacationsNoApproved", () => ({ default: () => vacations() }));
vi.mock("@/actions/get-dashboard-approval-summary", () => ({ getDashboardApprovalSummary: () => summary() }));
vi.mock("@/app/(dashboard)/_components/usertabs", () => ({ default: () => null }));
vi.mock("@/app/(dashboard)/_components/data-table", () => ({ DataTable: () => null }));
vi.mock("@/app/(dashboard)/_components/data-table-hour", () => ({ DataTableHour: () => null }));
vi.mock("@/app/(dashboard)/_components/data-table-vacaciones", () => ({ DataTableVacations: () => null }));
vi.mock("@/app/(dashboard)/_components/columns", () => ({ columns: [] }));
vi.mock("@/app/(dashboard)/_components/columns-hour", () => ({ columnsHour: [] }));
vi.mock("@/app/(dashboard)/_components/columms-vacations", () => ({ columnVacations: [] }));
import Home from "@/app/(dashboard)/(routes)/(root)/page";

describe("carga del inicio según permisos", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    getUser.mockResolvedValue({ data: { user: { id: "user-id", email: "test@example.test" } } });
    profile.mockResolvedValue([{ id: "user-id", admin: null }]);
    pendingChanges.mockResolvedValue([]);
    requests.mockResolvedValue([]); rests.mockResolvedValue([]); vacations.mockResolvedValue([]);
    summary.mockResolvedValue({ pendingCompensatoryRequests: 0, pendingCompensatoryRests: 0, pendingVacations: 0 });
  });
  it("el usuario normal no consulta colas ni resumen administrativos", async () => {
    expect(await Home()).toBeTruthy();
    expect(requests).not.toHaveBeenCalled(); expect(rests).not.toHaveBeenCalled();
    expect(vacations).not.toHaveBeenCalled(); expect(summary).not.toHaveBeenCalled();
    expect(pendingChanges).not.toHaveBeenCalled();
  });
  it("las propuestas pendientes tienen controles propios y evitan el estado vacío móvil", async () => {
    profile.mockResolvedValue([{ id: "user-id", admin: "admin", is_active: true }]);
    pendingChanges.mockResolvedValue([{ id: "v", owner_id: "other", revision: 1, days: 1,
      start_date: "2099-01-01", finish_date: "2099-01-01", new_start: "2099-02-01", new_finish: "2099-02-01" }]);
    render(await Home());
    expect(screen.getByRole("button", { name: "Aprobar cambio" })).toBeEnabled();
    expect(screen.queryByText("No tienes solicitudes pendientes de aprobación.")).toBeNull();
    const link = screen.getByRole("link", { name: "Ver vacaciones pendientes" });
    expect(link).toHaveAttribute("href", "#vacation-changes");
    expect(link.closest("article")).toHaveTextContent("Vacaciones1");
    expect(screen.getByText("Descansos pendientes")).toBeVisible();
    expect(screen.getByRole("link", { name: "Ver cambios" })).toHaveAttribute("href", "#vacation-changes");
    expect(screen.getByText("1 cambio de fechas por revisar.")).toBeVisible();
  });
  it("distingue las solicitudes iniciales de los traslados y no cuenta la propuesta propia", async () => {
    profile.mockResolvedValue([{ admin: "admin", is_active: true }]);
    summary.mockResolvedValue({ pendingCompensatoryRequests: 0, pendingCompensatoryRests: 0, pendingVacations: 2 });
    pendingChanges.mockResolvedValue(["user-id", "other", "another"].map((id) => ({
      id, owner_id: id, revision: 1, days: 1, start_date: "2099-01-01", finish_date: "2099-01-01",
      new_start: "2099-02-01", new_finish: "2099-02-01",
    })));
    render(await Home());
    const link = screen.getByRole("link", { name: "Ver vacaciones pendientes" });
    expect(link).toHaveAttribute("href", "#mobile-vacation-requests");
    expect(link.closest("article")).toHaveTextContent("Vacaciones4");
    expect(screen.getByText("2 cambios de fechas por revisar.")).toBeVisible();
  });
  it("impide la cola a un administrador inactivo", async () => {
    profile.mockResolvedValue([{ id: "user-id", admin: "admin", is_active: false }]);
    await expect(Home()).rejects.toThrow();
    expect(pendingChanges).not.toHaveBeenCalled();
  });
  it("el administrador carga las colas y el resumen", async () => {
    profile.mockResolvedValue([{ id: "user-id", admin: "admin" }]);
    expect(await Home()).toBeTruthy();
    expect(requests).toHaveBeenCalledOnce(); expect(rests).toHaveBeenCalledOnce();
    expect(vacations).toHaveBeenCalledOnce(); expect(summary).toHaveBeenCalledOnce();
  });
  it("redirige una sesión ausente antes de consultar perfiles", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    await expect(Home()).rejects.toThrow("REDIRECT:/login");
    expect(profile).not.toHaveBeenCalled();
  });
});
