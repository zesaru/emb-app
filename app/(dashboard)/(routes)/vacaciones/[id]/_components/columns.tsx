"use client"

import { ChangeDatesButton } from "@/app/(dashboard)/_components/change-dates-button"
import { formatVacationDate } from "@/lib/vacations/dates"
import { ColumnDef } from "@tanstack/react-table"
import { VacationsWithUser } from '@/types/collections';
import { CancelRequestButton } from "@/app/(dashboard)/_components/cancel-request-button";
import { SuperAdminForceCancelButton } from "@/app/(dashboard)/_components/super-admin-force-cancel-button";

function isCancelled(row: VacationsWithUser) {
  return Boolean((row as { cancelled_at?: string | null }).cancelled_at);
}

export const columns: ColumnDef<VacationsWithUser>[] = [
  {
    accessorKey: "request_date",
    header: "Fecha de Solicitud",
    cell: ({ row }) => {
      const date = row.getValue("request_date") as string | null;
      if (date) {
        const formatted = formatVacationDate(date);
        return <div className="text-gray-600 font-medium">{formatted}</div>;
      }
      return <div className="text-gray-400">-</div>;
    },
  },
  {
    accessorKey: "period",
    header: "Período",
    cell: ({ row }) => {

      const start = row.original.start as string | null;
      const finish = row.original.finish as string | null;

      return <div className="text-gray-800">{formatVacationDate(start)} – {formatVacationDate(finish)}</div>;
    },
  },
  {
    accessorKey: "days",
    header: "Días Solicitados",
    cell: ({ row }) => {
      const days = Number(row.getValue("days") ?? 0);
      if (days > 0) {
        return (
          <div className="inline-flex items-center justify-center px-3 py-1 bg-purple-50 border border-purple-200 text-purple-700 text-sm font-medium rounded">
            {days} días
          </div>
        );
      }
      return <div className="text-gray-400">-</div>;
    },
  },
  {
    accessorKey: "approve_request",
    header: "Estado",
    cell: ({ row }) => {
      if (isCancelled(row.original)) {
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-50 text-red-600">
            Cancelada
          </span>
        );
      }
      const approved = row.getValue("approve_request");
      if (approved) {
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800">
            Aprobado
          </span>
        );
      }
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800">
          Pendiente
        </span>
      );
    },
  },
  {
    id: "accion",
    header: "Acción",
    cell: ({ row }) => (
      <div
        key={`${row.original.id}:${row.original.revision}`}
        className="flex flex-col items-start gap-1"
      >
        {!isCancelled(row.original) && <ChangeDatesButton row={row.original} />}
        <CancelRequestButton
          revision={row.original.revision}
          requestId={row.original.id ?? ""}
          ownerId={row.original.id_user ?? ""}
          isPending={!row.original.approve_request && !isCancelled(row.original)}
          resource="vacation"
        />
        <SuperAdminForceCancelButton
          revision={row.original.revision}
          requestId={row.original.id ?? ""}
          isCancelled={isCancelled(row.original)}
          resource="vacation"
        />
      </div>
    ),
  },
]
