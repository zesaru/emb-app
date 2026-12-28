import { beforeEach, expect, it, vi } from "vitest";
import Page from "@/app/(dashboard)/(routes)/vacaciones/[id]/page";

const mocks = vi.hoisted(() => ({ user: vi.fn(), profile: vi.fn(), vacations: vi.fn() }));
vi.mock("@/lib/auth/request-user", () => ({ getRequestUser: mocks.user, getRequestUserProfile: mocks.profile }));
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.user } }) }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error("REDIRECT:" + path); } }));
vi.mock("@/actions/getVacationswithUserById", () => ({ default: mocks.vacations }));
vi.mock("@/actions/getUsersById", () => ({ default: async () => [] }));
vi.mock("@/actions/getUserVacationGrantSummary", () => ({ default: async () => null }));
vi.mock("@/app/(dashboard)/(routes)/vacaciones/[id]/_components/data-table", () => ({ DataTable: () => null }));
vi.mock("@/app/(dashboard)/(routes)/vacaciones/[id]/_components/columns", () => ({ columns: [] }));
vi.mock("@/app/(dashboard)/_components/vacation-changes", () => ({ VacationChanges: () => null }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ data: { user: { id: "me" } }, error: null });
  mocks.vacations.mockResolvedValue([]);
});

it.each([
  ["me", null, false], ["other", "admin", false], ["other", null, true],
])("impide consultar historial de %s con rol %s y activo %s", async (id, admin, is_active) => {
  mocks.profile.mockResolvedValue({ data: { admin, is_active } });
  await expect(Page({ params: Promise.resolve({ id }) })).rejects.toThrow();
  expect(mocks.vacations).not.toHaveBeenCalled();
});
it.each([["me", null], ["other", "admin"]])("accede al historial de %s con rol %s activo", async (id, admin) => {
  mocks.profile.mockResolvedValue({ data: { admin, is_active: true } });
  await Page({ params: Promise.resolve({ id }) });
  expect(mocks.vacations).toHaveBeenCalledWith(id);
});
