import * as React from "react";
import { NextResponse } from "next/server";
import { MonthlyRestReport } from "@/components/email/templates/system/monthly-rest-report";
import { isEmailDeliveryEnabled, isEmailTestMode } from "@/components/email/utils/email-config";
import { verifyCronSecret } from "@/lib/cron/verify-cron-secret";
import { sendOrCaptureEmail } from "@/lib/email/dev-email-outbox";
import {
  firstRestReportDate,
  listMonthlyRestReportRecipients,
  loadMonthlyRestReport,
  restReportPreviewRecipient,
  scheduledRestReportRun,
} from "@/lib/reporting/monthly-rest-report";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const bucketName = "monthly-rest-report-dispatch";
const markerOptions = { contentType: "application/json", upsert: false };

export async function GET(request: Request, { params }: { params: Promise<{ run: string }> }) {
  const verification = verifyCronSecret(request);
  if (!verification.authorized) return verification.response;

  const { run } = await params;
  if (run !== "preview" && run !== "delivery") {
    return NextResponse.json({ sent: false }, { status: 404 });
  }
  if (process.env.VERCEL_ENV !== "production" || !isEmailDeliveryEnabled() || isEmailTestMode()) {
    return NextResponse.json({ sent: false, reason: "email_disabled" }, { status: 503 });
  }
  const date = scheduledRestReportRun(new Date(), run);
  if (!date) return NextResponse.json({ sent: false, reason: "outside_schedule" });

  let stage = "storage";
  try {
    const storage = getSupabaseAdminClient().storage;
    const bucket = await storage.getBucket(bucketName);
    if (bucket.error || bucket.data?.public !== false) throw new Error("El registro de envíos no está disponible.");
    const markers = storage.from(bucketName);

    if (run === "delivery" && date === firstRestReportDate) {
      const { data: previewAccepted } = await markers.exists(`${date}/preview.accepted.json`);
      if (!previewAccepted) {
        return NextResponse.json({ sent: false, reason: "preview_not_confirmed" }, { status: 409 });
      }
    }

    stage = "report";
    const [rows, recipients] = await Promise.all([
      loadMonthlyRestReport(date),
      run === "preview" ? [restReportPreviewRecipient] : listMonthlyRestReportRecipients(),
    ]);
    if (!recipients.length) throw new Error("El informe no tiene destinatarios.");

    const month = new Intl.DateTimeFormat("es", { timeZone: "UTC", month: "long", year: "numeric" })
      .format(new Date(`${date}T00:00:00Z`));
    const subject = `${run === "preview" ? "[PRUEBA] " : ""}Informe mensual de vacaciones y descansos compensatorios — ${month}`;

    stage = "claim";
    // Storage rejects competing inserts for this object. Keep the claim on an
    // uncertain result to avoid sending the same message again.
    const claimPath = `${date}/${run}.claim.json`;
    const claim = await markers.upload(claimPath, JSON.stringify({ startedAt: new Date().toISOString() }), markerOptions);
    if (claim.error) {
      const { data: alreadyClaimed } = await markers.exists(claimPath);
      if (alreadyClaimed) return NextResponse.json({ sent: false, reason: "already_claimed" });
      throw new Error("No se pudo reservar la ejecución.");
    }

    stage = "delivery";
    const delivery = await sendOrCaptureEmail({
      to: recipients,
      subject,
      react: React.createElement(MonthlyRestReport, { rows, date }),
      templateName: run === "preview" ? "MonthlyRestReportPreview" : "MonthlyRestReport",
    });
    if (delivery.deliveryMode !== "sent") throw new Error("La entrega de correo está deshabilitada.");

    stage = "receipt";
    const receipt = await markers.upload(`${date}/${run}.accepted.json`, JSON.stringify({
      acceptedAt: new Date().toISOString(),
      recipientCount: recipients.length,
    }), markerOptions);
    if (receipt.error) throw new Error("No se pudo guardar el resultado.");
    return NextResponse.json({ sent: true, recipientCount: recipients.length });
  } catch {
    console.error("monthly-rest-report failed", { run, date, stage });
    return NextResponse.json({ sent: false, reason: stage }, { status: 500 });
  }
}
