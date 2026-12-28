"use server";

import { revalidatePath } from "next/cache";

import { requireCurrentUserSuperAdmin } from "@/lib/auth/admin-check";
import { uuidSchema } from "@/lib/validation/schemas";
import { createClient } from "@/utils/supabase/server";

const ERROR_MESSAGES: Record<string, string> = {
  NOT_AUTHORIZED: "No autorizado: se requieren privilegios de super administrador",
  VACATION_NOT_FOUND: "Solicitud no encontrada",
  ALREADY_CANCELLED: "La solicitud ya estaba cancelada",
};

export default async function superAdminForceCancelVacation(vacationId: string, revision: number) {
  try {
    await requireCurrentUserSuperAdmin();
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "No autorizado" };
  }

  if (!uuidSchema.safeParse(vacationId).success || !Number.isSafeInteger(revision) || revision < 0) {
    return { success: false, error: "Datos inválidos" };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("super_admin_force_cancel_vacation", {
    p_id: vacationId,
    p_revision: revision,
  });

  if (error) {
    if (error.message === "VACATION_CHANGED") {
      return {
        success: false,
        error: "La solicitud cambió. Revisa los datos actuales antes de volver a cancelar.",
        conflict: true,
      };
    }
    const message = ERROR_MESSAGES[error.message] || "Error al eliminar la solicitud";
    return { success: false, error: message };
  }

  revalidatePath("/");
  revalidatePath("/vacaciones");
  revalidatePath("/vacaciones/[id]", "page");
  revalidatePath("/calendar");

  return { success: true };
}
