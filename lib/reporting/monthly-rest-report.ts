import { formatInTimeZone } from "date-fns-tz";
import { getSystemEmail } from "@/components/email/utils/email-config";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { vacationDate, vacationMonth, vacationToday } from "@/lib/vacations/dates";
import { availableGrantBuckets, type ExpirationBucket } from "./staff-report";

export const firstRestReportDate = "2026-11-30";
export const restReportPreviewRecipient = "cmurillo@embperujapan.org";

export type RestReportRun = "preview" | "delivery";

export type MonthlyRestReportRow = {
  id: string;
  name: string;
  vacationDays: number;
  firstExpiration: ExpirationBucket | undefined;
  compensatoryHours: number;
  latestVacation: string | null;
  vacationInProgress: boolean;
};

export function scheduledRestReportRun(now: Date, run: RestReportRun): string | null {
  const today = vacationToday(now);
  const tomorrow = vacationToday(new Date(now.getTime() + 86_400_000));
  const time = formatInTimeZone(now, "Asia/Tokyo", "HH:mm");
  if (today < firstRestReportDate || tomorrow !== vacationMonth(now).end) return null;
  if (run === "preview") {
    return today === firstRestReportDate && time >= "14:30" && time < "15:30" ? today : null;
  }
  return time >= "15:30" && time < "16:30" ? today : null;
}

type Batch<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

async function readAll<T>(read: (first: number, last: number) => Batch<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let first = 0; ; first += 500) {
    const result = await read(first, first + 499);
    if (result.error || !result.data) throw new Error("No se pudo completar la lectura del informe mensual.");
    rows.push(...result.data);
    if (result.data.length < 500) return rows;
  }
}

export async function loadMonthlyRestReport(today: string): Promise<MonthlyRestReportRow[]> {
  const db = getSupabaseAdminClient();
  const staff = await readAll((first, last) => db.from("users")
    .select("id,name,num_compensatorys")
    .eq("is_active", true).eq("is_diplomatic", false)
    .order("id").range(first, last));
  if (!staff.length) throw new Error("No hay colaboradores activos para el informe mensual.");

  const ids = staff.map(({ id }) => id);
  const [grants, vacations] = await Promise.all([
    readAll((first, last) => db.from("vacation_grants")
      .select("user_id,granted_on,expires_on,days_remaining")
      .in("user_id", ids).gt("days_remaining", 0).lte("granted_on", today).gte("expires_on", today)
      .order("id").range(first, last)),
    readAll((first, last) => db.from("vacations")
      .select("id,id_user,start,finish")
      .in("id_user", ids).is("cancelled_at", null).eq("approve_request", true).gt("days", 0)
      .order("id").range(first, last)),
  ]);

  return staff.map((employee): MonthlyRestReportRow => {
    const expirations = availableGrantBuckets(grants.filter((grant) => grant.user_id === employee.id), today);
    let latestVacation: string | null = null;
    let vacationInProgress = false;
    for (const vacation of vacations) {
      if (vacation.id_user !== employee.id) continue;
      const start = vacationDate(vacation.start), finish = vacationDate(vacation.finish);
      if (!start || !finish || start > today || finish < start) continue;
      if (finish >= today) vacationInProgress = true;
      else if (!latestVacation || finish > latestVacation) latestVacation = finish;
    }
    return {
      id: employee.id,
      name: employee.name?.trim() || "Sin nombre registrado",
      vacationDays: expirations.reduce((sum, grant) => sum + grant.days, 0),
      firstExpiration: expirations[0],
      compensatoryHours: Number(employee.num_compensatorys ?? 0),
      latestVacation,
      vacationInProgress,
    };
  }).sort((a, b) => b.vacationDays - a.vacationDays || a.name.localeCompare(b.name, "es"));
}

export async function listMonthlyRestReportRecipients(): Promise<string[]> {
  const db = getSupabaseAdminClient();
  const diplomats = await readAll((first, last) => db.from("users").select("email")
    .eq("is_active", true).eq("is_diplomatic", true)
    .order("id").range(first, last));
  const excluded = new Set(["sistema@embperujapan.org", getSystemEmail().trim().toLowerCase()]);
  return Array.from(new Set(diplomats.map(({ email }) => email.trim().toLowerCase())))
    .filter((email) => email.endsWith("@embperujapan.org") && !excluded.has(email))
    .sort();
}
