"use server";

import { revalidatePath } from "next/cache";

import { uuidSchema } from "@/lib/validation/schemas";
import { createClient } from "@/utils/supabase/server";

const ERROR_MESSAGES: Record<string, string> = {
  VACATION_NOT_FOUND: "Solicitud no encontrada",
  NOT_OWNER: "No autorizado: esta solicitud no te pertenece",
  ALREADY_CANCELLED: "La solicitud ya estaba cancelada",
  ALREADY_APPROVED: "No se puede cancelar una solicitud ya aprobada",
};

export default async function cancelVacation(vacationId: string, revision: number) {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "No autenticado" };
  }

  if (!uuidSchema.safeParse(vacationId).success || !Number.isSafeInteger(revision) || revision < 0) {
    return { success: false, error: "Datos inválidos" };
  }

  const { error } = await supabase.rpc("cancel_own_vacation", {
    p_vacation_id: vacationId,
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
    const message = ERROR_MESSAGES[error.message] || "Error al cancelar la solicitud";
    return { success: false, error: message };
  }

  revalidatePath(`/vacaciones/${user.id}`);
  revalidatePath("/vacaciones");
  revalidatePath("/");

  return { success: true };
}
