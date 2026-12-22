"use client";

import { createContext, useContext, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { changeVacationDates } from "@/actions/change-vacation-dates";
import { messages, type Change, type Proposal } from "@/lib/vacations/changes";
import { formatVacationDate, vacationToday } from "@/lib/vacations/dates";
import type { VacationRecord } from "@/actions/list-vacation-records";

type State = { viewer: string; proposals: Proposal[] };
const Context = createContext<State>({ viewer: "", proposals: [] });

function dayLabel(value: string | number | null) {
  return String(value) + (Number(value) === 1 ? " día" : " días");
}

function useChange(close?: () => void) {
  const router = useRouter();
  const [busy, transition] = useTransition();
  function submit(change: Change) {
    transition(async () => {
      try {
        const result = await changeVacationDates(change);
        if (result.error) {
          toast.error(result.error);
          if (!result.conflict) return;
        } else if (result.warning) toast.warning(result.warning);
        else toast.success(messages[change.operation]);
        close?.();
        router.refresh();
      } catch {
        toast.error("No se pudo confirmar el cambio. Actualiza la página antes de volver a intentarlo.");
      }
    });
  }
  return { submit, busy };
}

export function ChangePanel({ viewer, proposals, children }: State & { children: React.ReactNode }) {
  const { submit, busy } = useChange();
  return <Context.Provider value={{ viewer, proposals }}>
    {proposals.length > 0 && <section className="m-4 rounded-lg border border-indigo-200 bg-indigo-50 p-4">
      <h2 className="font-semibold text-indigo-950">Cambios de fechas por revisar</h2>
      {proposals.map(p => {
        const target = { id: p.id, revision: p.revision };
        const expired = p.start_date <= vacationToday() || p.new_start < vacationToday();
        return <div key={p.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-indigo-200 pt-3 text-sm">
          <div>
            <strong>{p.person} · {dayLabel(p.days)}</strong>
            <p>Vigente · {formatVacationDate(p.start_date)} – {formatVacationDate(p.finish_date)}</p>
            <p>Propuesta · {formatVacationDate(p.new_start)} – {formatVacationDate(p.new_finish)}</p>
            {expired && <p>El periodo ya no admite aprobación.</p>}
          </div>
          {viewer === p.owner_id
            ? <Button disabled={busy} variant="outline" onClick={() => submit({ ...target, operation: "withdraw" })}>Retirar propuesta</Button>
            : <div className="flex flex-wrap gap-2">
              <Button disabled={busy || expired} onClick={() => submit({ ...target, operation: "accept" })}>Aprobar cambio</Button>
              <Button disabled={busy} variant="outline" onClick={() => submit({ ...target, operation: "reject" })}>Rechazar cambio</Button>
            </div>}
        </div>;
      })}
    </section>}
    {children}
  </Context.Provider>;
}

type Editable = Pick<VacationRecord, "id" | "id_user" | "revision" | "start" | "finish" | "days" | "approve_request">;

export function ChangeDatesButton({ row }: { row: Editable }) {
  const { viewer, proposals } = useContext(Context);
  if (viewer !== row.id_user || !row.start || !row.finish || proposals.some(p => p.id === row.id)) return null;
  if (row.approve_request && row.start <= vacationToday()) return null;
  return <Editor key={row.id + row.revision} row={row} />;
}

function Editor({ row }: { row: Editable }) {
  const [open, setOpen] = useState(false);
  const { submit, busy } = useChange(() => setOpen(false));
  const [start, setStart] = useState(row.start ?? "");
  const [finish, setFinish] = useState(row.finish ?? "");
  const [days, setDays] = useState(String(row.days ?? ""));
  const approved = !!row.approve_request;
  const title = approved ? "Proponer cambio" : "Cambiar fechas";
  const today = vacationToday();
  const unchanged = start === row.start && finish === row.finish && Number(days) === row.days;
  return <Dialog open={open} onOpenChange={value => {
    if (busy) return;
    setOpen(value);
    setStart(row.start ?? "");
    setFinish(row.finish ?? "");
    setDays(String(row.days ?? ""));
  }}>
    <DialogTrigger asChild><Button variant="outline" size="sm">{title}</Button></DialogTrigger>
    <DialogContent className="max-h-[90dvh] w-[94vw] max-w-md overflow-y-auto rounded-lg">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>Periodo actual · {formatVacationDate(row.start)} – {formatVacationDate(row.finish)} · {dayLabel(row.days)}</DialogDescription>
      </DialogHeader>
      <form className="space-y-4 text-sm" onSubmit={event => {
        event.preventDefault();
        if (!busy && !unchanged) submit({ id: row.id, revision: row.revision, start, finish, days: Number(days), operation: approved ? "propose" : "edit" });
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="min-w-0">Inicio<Input required type="date" min={today} value={start} onChange={e => setStart(e.target.value)} /></label>
          <label className="min-w-0">Fin inclusive<Input required type="date" min={start > today ? start : today} value={finish} onChange={e => setFinish(e.target.value)} /></label>
        </div>
        <label className="block">Días solicitados<Input required type="number" min={1} max={30} readOnly={approved} value={days} onChange={e => setDays(e.target.value)} /></label>
        <p className="rounded-md bg-indigo-50 p-3 text-indigo-950">{approved
          ? "Se mantienen los días descontados y las fechas originales hasta que un administrador apruebe el cambio."
          : "La solicitud seguirá pendiente. El saldo se descontará al aprobarla."}</p>
        <label key={start + finish + days} className="flex items-start gap-2">
          <input required type="checkbox" className="mt-1" />
          Confirmo {dayLabel(days)} {start === finish ? "el " + formatVacationDate(start) : "del " + formatVacationDate(start) + " al " + formatVacationDate(finish)}.
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
          <Button disabled={busy || unchanged}>{busy ? "Guardando…" : approved ? "Enviar propuesta" : "Guardar cambios"}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
