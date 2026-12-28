import { beforeEach, expect, it, vi } from "vitest";
import { backupService } from "@/lib/backup/backup-service";
import { restoreBackup } from "@/actions/restore-backup";
import { POST } from "@/app/api/restore/route";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(() => ({ rpc: vi.fn() })),
  authorize: vi.fn(),
  list: vi.fn(async () => []),
  mail: vi.fn(),
}));
vi.mock("@/lib/auth/admin-check", () => ({ requireCurrentUserSuperAdminAndActive: mocks.authorize }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdminClient: mocks.admin }));
vi.mock("@/utils/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/backup/storage-manager", () => ({
  storageManager: { listLocalBackups: mocks.list, listCloudBackups: mocks.list },
}));
vi.mock("@/lib/backup/email-notifier", () => ({
  emailNotifier: { notifyRestoreFailure: mocks.mail, notifyRestoreSuccess: mocks.mail },
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.authorize.mockResolvedValue("super-admin");
});

const request = () => new Request("http://localhost/api/restore", {
  method: "POST", body: JSON.stringify({ backupId: "backup-1" }),
});

it("el servicio bloquea toda copia del panel antes de abrir archivos o solicitar privilegios", async () => {
  const result = await backupService.restoreBackup("backup-1");
  expect(mocks.admin).not.toHaveBeenCalled();
  expect(mocks.list).not.toHaveBeenCalled();
  expect(result).toMatchObject({ success: false, tablesAffected: [], code: "RESTORE_DISABLED" });
});

it("la acción rechaza incluso al superadministrador sin enviar correos", async () => {
  const result = await restoreBackup("backup-1");
  expect(mocks.authorize).toHaveBeenCalledOnce();
  expect(result).toMatchObject({ success: false, error: expect.stringMatching(/permisos.*consumos/i) });
  expect(mocks.mail).not.toHaveBeenCalled();
});

it("las pestañas antiguas reciben un conflicto sin escrituras", async () => {
  const response = await POST(request());
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({ success: false, tablesAffected: [], code: "RESTORE_DISABLED" });
  expect(mocks.admin).not.toHaveBeenCalled();
  expect(mocks.mail).not.toHaveBeenCalled();
});

it("la API comprueba el acceso antes de explicar el bloqueo", async () => {
  mocks.authorize.mockRejectedValueOnce(new Error("No autorizado"));
  const response = await POST(request());
  expect(response.status).toBe(403);
  expect(await response.text()).not.toContain("RESTORE_DISABLED");
  expect(mocks.admin).not.toHaveBeenCalled();
});
