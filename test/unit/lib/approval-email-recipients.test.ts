import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getApprovalEmailRecipients } from "@/lib/notifications/approval-email-recipients";

const getSupabaseAdminClientMock = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: (...args: any[]) => getSupabaseAdminClientMock(...args),
}));

function makeUsersClient(rows: unknown[]) {
  const selectMock = vi.fn().mockResolvedValue({ data: rows, error: null });
  const fromMock = vi.fn(() => ({ select: selectMock }));
  return { from: fromMock, __mocks: { fromMock, selectMock } };
}

describe("getApprovalEmailRecipients", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("EMAIL_TEST_MODE", "false");
  });

  afterEach(() => vi.unstubAllEnvs());

  it("incluye admins y super_admins activos, excluye usuarios normales", async () => {
    getSupabaseAdminClientMock.mockReturnValue(
      makeUsersClient([
        { id: "1", email: "admin@test.com", admin: "admin", role: "admin", is_active: true },
        { id: "2", email: "super@test.com", admin: "admin", role: "super_admin", is_active: true },
        { id: "3", email: "user@test.com", admin: null, role: "user", is_active: true },
      ]),
    );

    expect(await getApprovalEmailRecipients()).toEqual({
      adminCount: 2,
      recipients: ["admin@test.com", "super@test.com"],
    });
  });

  it("excluye admins inactivos", async () => {
    getSupabaseAdminClientMock.mockReturnValue(
      makeUsersClient([
        { id: "1", email: "active-admin@test.com", admin: "admin", role: "admin", is_active: true },
        { id: "2", email: "inactive-admin@test.com", admin: "admin", role: "admin", is_active: false },
      ]),
    );

    expect(await getApprovalEmailRecipients()).toEqual({
      adminCount: 1,
      recipients: ["active-admin@test.com"],
    });
  });

  it("excluye la cuenta del embajador de los avisos aunque tenga permisos de administrador", async () => {
    getSupabaseAdminClientMock.mockReturnValue(makeUsersClient([
      { id: "1", email: "Embajador@test.com", position: " Embajador ", role: "super_admin", is_active: true },
      { id: "2", email: "otro-admin@test.com", position: "Embajador consejero", role: "admin", is_active: true },
    ]));

    expect(await getApprovalEmailRecipients()).toEqual({
      adminCount: 1,
      recipients: ["otro-admin@test.com"],
    });
  });

  it("evita que el modo de prueba vuelva a añadir el correo de la embajadora", async () => {
    vi.stubEnv("EMAIL_TEST_MODE", "true");
    vi.stubEnv("EMAIL_TEST_USER", "EMBAJADORA@test.com");
    vi.stubEnv("EMBPERUJAPAN_EMAIL", "sistema@test.com");
    getSupabaseAdminClientMock.mockReturnValue(makeUsersClient([
      { id: "1", email: "embajadora@test.com", position: "Embajadora extraordinaria y plenipotenciaria", role: "user", is_active: true },
      { id: "2", email: "otro-admin@test.com", role: "admin", is_active: true },
    ]));

    expect(await getApprovalEmailRecipients()).toEqual({
      adminCount: 1,
      recipients: ["sistema@test.com"],
    });
  });

  it("lanza error si la consulta falla", async () => {
    const client = makeUsersClient([]);
    client.__mocks.selectMock.mockResolvedValue({ data: null, error: { message: "db error" } });
    getSupabaseAdminClientMock.mockReturnValue(client);

    await expect(getApprovalEmailRecipients()).rejects.toThrow("No se pudo obtener la lista de administradores");
  });
});
