import { formatInTimeZone } from "date-fns-tz";
import { History } from "lucide-react";
import type { Database } from "@/types/database.type";
import { formatVacationDate } from "@/lib/vacations/dates";
import type { Change } from "@/lib/vacations/changes";

export type HistoryEvent = Database["public"]["Functions"]["vacation_change_history"]["Returns"][number];

const labels: Record<Change["operation"], string> = {
  edit: "Fechas actualizadas",
  propose: "Cambio propuesto",
  accept: "Cambio aprobado",
  reject: "Cambio rechazado",
  withdraw: "Propuesta retirada",
};

function period(start: string | null, finish: string | null, days: number | null) {
  const dates = start === finish ? formatVacationDate(start) : formatVacationDate(start) + " – " + formatVacationDate(finish);
  return dates + " · " + (days ?? "—") + (days === 1 ? " día" : " días");
}

export function VacationChangeHistory({ events }: { events: HistoryEvent[] }) {
  return (
    <section aria-labelledby="change-history" className="border-t border-slate-200 p-4 sm:p-6">
      <h2 id="change-history" className="flex items-center gap-2 font-semibold text-slate-950">
        <History aria-hidden="true" className="h-5 w-5 shrink-0 text-indigo-600" />
        Historial de cambios de fechas
      </h2>
      {events.length === 0 && <p className="mt-2 text-sm text-slate-600">Aún no hay cambios de fechas.</p>}
      <ol className="ml-2 mt-4 border-l border-slate-200 text-sm">
        {events.map(event => {
          const applied = event.operation === "edit" || event.operation === "accept";
          return (
            <li key={event.vacation_id + event.revision} className="relative grid gap-3 pb-6 pl-4 last:pb-0 md:grid-cols-3">
              <span aria-hidden="true" className={`absolute -left-1.5 top-1 h-3 w-3 rounded-full ring-4 ring-white ${applied ? "bg-emerald-600" : "bg-slate-400"}`} />
              <div className="min-w-0 break-words">
                <h3 className="font-semibold text-slate-950">{labels[event.operation as Change["operation"]]}</h3>
                <p className="text-slate-600">{event.actor_name || "Usuario"} · <time dateTime={event.changed_at}>
                  {formatInTimeZone(event.changed_at, "Asia/Tokyo", "dd/MM/yyyy HH:mm")} JST
                </time></p>
              </div>
              <dl className="grid gap-2 tabular-nums md:col-span-2 md:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-slate-600">Periodo original</dt>
                  <dd>{period(event.old_start, event.old_finish, event.old_days)}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-slate-600">{applied ? "Nuevo periodo" : "Propuesta"}</dt>
                  <dd>{period(event.new_start, event.new_finish, event.new_days)}</dd>
                </div>
              </dl>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
