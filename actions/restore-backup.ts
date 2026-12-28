"use server";

import { backupService } from "@/lib/backup/backup-service";
import { emailNotifier } from "@/lib/backup/email-notifier";
import { RestoreResult } from "@/lib/backup/backup-types";
import { requireCurrentUserSuperAdminAndActive } from "@/lib/auth/admin-check";

export const restoreBackup = async (backupId: string): Promise<RestoreResult> => {
  try {
    await requireCurrentUserSuperAdminAndActive();
  } catch (error) {
    return {
      success: false,
      code: "FORBIDDEN",
      restoredAt: new Date(),
      tablesAffected: [],
      error: error instanceof Error ? error.message : "No autorizado"
    };
  }

  const result = await backupService.restoreBackup(backupId);

  if (result.code === "RESTORE_DISABLED") return result;
  if (result.success) {
    await emailNotifier.notifyRestoreSuccess(result.tablesAffected);
  } else {
    await emailNotifier.notifyRestoreFailure(result.error || "Error desconocido");
  }

  return result;
};
