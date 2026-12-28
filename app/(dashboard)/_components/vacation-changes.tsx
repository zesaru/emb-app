import { createClient } from "@/utils/supabase/server";
import type { Proposal } from "@/lib/vacations/changes";
import { vacationToday } from "@/lib/vacations/dates";
import { ChangePanel, type VacationPeriod } from "./change-dates-button";
import { VacationChangeHistory, type HistoryEvent } from "./vacation-change-history";

const batchSize = 1000;

async function readBatches<T>(
  query: (first: number, last: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  message: string,
) {
  const rows: T[] = [];
  for (let first = 0; ; first += batchSize) {
    const { data, error } = await query(first, first + batchSize - 1);
    if (error || !data) throw new Error(message);
    rows.push(...data);
    if (data.length < batchSize) return rows;
  }
}

export async function getPendingVacationChanges(staffOnly: boolean, owner?: string) {
  const client = await createClient();
  return readBatches<Proposal>((first, last) => {
    const query = client.rpc("pending_active_vacation_changes", { p_staff_only: staffOnly });
    if (owner) query.eq("owner_id", owner);
    return query.order("start_date").order("id").range(first, last);
  }, "No se pudieron cargar las propuestas de vacaciones.");
}

export async function VacationChanges({ viewer, owner, children }: {
  viewer: string; owner?: string; children: React.ReactNode;
}) {
  const client = await createClient();
  const today = vacationToday();
  const [proposals, history, periods] = await Promise.all([
    getPendingVacationChanges(!owner, owner),
    owner ? readBatches<HistoryEvent>((first, last) =>
      client.rpc("vacation_change_history", { p_owner_id: owner })
        .order("changed_at", { ascending: false }).order("vacation_id").order("revision", { ascending: false })
        .range(first, last), "No se pudo cargar el historial de cambios de fechas.") : [],
    // The editor is owner-only. Fetch just their relevant intervals across all
    // pages and filters. A failed advisory check must not prevent an edit.
    !owner || owner === viewer ? readBatches<VacationPeriod>((first, last) =>
      client.from("vacations").select("id,start,finish")
        .eq("id_user", viewer).is("cancelled_at", null).gte("finish", today)
        .order("id").range(first, last), "No se pudieron comprobar las fechas.").catch(() => null) : [],
  ]);
  return <>
    <ChangePanel viewer={viewer} proposals={proposals} periods={periods}>{children}</ChangePanel>
    {owner && <VacationChangeHistory events={history} />}
  </>;
}
