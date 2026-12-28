"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { requireUserActive, requireAdmin } from "@/lib/auth/admin-check";
import { changeSchema, messages } from "@/lib/vacations/changes";
import { formatVacationDate } from "@/lib/vacations/dates";
import { sendOrCaptureEmail } from "@/lib/email/dev-email-outbox";
import { getApprovalEmailRecipients } from "@/lib/notifications/approval-email-recipients";
import { buildUrl, resolveEmailRecipients } from "@/components/email/utils/email-config";

export async function changeVacationDates(input: unknown) {
  const parsed = changeSchema.safeParse(input);
  if (!parsed.success) return { error: "Revisa las fechas y la cantidad de días (1 a 30)." };
  const change = parsed.data;
  const decision = change.operation === "accept" || change.operation === "reject";
  const client = await createClient();
  const { data: { user }, error: authError } = await client.auth.getUser();
  if (authError || !user) return { error: "Inicia sesión para continuar." };
  try {
    await requireUserActive(user.id);
    if (decision) await requireAdmin(user.id);
  } catch {
    return { error: "No tienes permiso para cambiar esta solicitud." };
  }
  const { data, error } = await client.rpc("change_vacation_dates", {
    p_id: change.id, p_revision: change.revision, p_operation: change.operation,
    ...("start" in change ? { p_start: change.start, p_finish: change.finish, p_days: change.days } : {}),
  });
  if (error || !data) {
    if (error?.message.includes("VACATION_CHANGED")) {
      return { error: "La solicitud cambió o ya no admite cambios. Revisa los datos actuales.", conflict: true };
    }
    return { error: "No se pudo guardar el cambio. Revisa el periodo y tus permisos." };
  }
  for (const path of ["/", "/vacaciones", "/vacaciones/" + data.owner, "/calendar", "/report"]) {
    revalidatePath(path);
  }
  try {
    const to = decision ? resolveEmailRecipients(data.email, data.email)
      : (await getApprovalEmailRecipients(user.email, change.operation === "edit" ? undefined : user.id)).recipients;
    if (!to?.length) {
      return { success: true, warning: "Se guardó el cambio, pero no hay destinatarios para el aviso por correo." };
    }
    await sendOrCaptureEmail({
      to, subject: "Vacaciones · " + messages[change.operation],
      triggeredByUserId: user.id, templateName: "VacationDatesChanged",
      react: <div>
        <h2>{messages[change.operation]}</h2>
        <p>{data.person}</p>
        <p>Periodo original · {formatVacationDate(data.start)} – {formatVacationDate(data.finish)} ({data.days} días)</p>
        <p>{change.operation === "edit" ? "Nuevo periodo" : "Periodo propuesto"} · {formatVacationDate(data.newStart)} – {formatVacationDate(data.newFinish)} ({data.newDays} días)</p>
        <a href={buildUrl(change.operation === "edit" ? "/" : "/vacaciones")}>Ver solicitudes</a>
      </div>,
    });
  } catch {
    return { success: true, warning: "Se guardó el cambio, pero falló el aviso por correo." };
  }
  return { success: true };
}
