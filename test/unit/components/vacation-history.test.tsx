import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { CancelRequestButton } from "@/app/(dashboard)/_components/cancel-request-button";
import { SuperAdminForceCancelButton } from "@/app/(dashboard)/_components/super-admin-force-cancel-button";
import { columns } from "@/app/(dashboard)/(routes)/vacaciones/[id]/_components/columns";
import { DataTable } from "@/app/(dashboard)/(routes)/vacaciones/[id]/_components/data-table";
import type { VacationsWithUser } from "@/types/collections";

const mocks = vi.hoisted(() => ({
  cancelVacation: vi.fn(),
  forceCancelVacation: vi.fn(),
  cancelCompensatorio: vi.fn(),
  forceCancelCompensatorio: vi.fn(),
  refresh: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.success } }));
vi.mock("@/actions/cancel-vacation", () => ({ default: mocks.cancelVacation }));
vi.mock("@/actions/super-admin-force-cancel-vacation", () => ({ default: mocks.forceCancelVacation }));
vi.mock("@/actions/cancel-compensatorio", () => ({ default: mocks.cancelCompensatorio }));
vi.mock("@/actions/super-admin-force-cancel-compensatorio", () => ({ default: mocks.forceCancelCompensatorio }));
vi.mock("@/app/(dashboard)/_components/change-dates-button", () => ({ ChangeDatesButton: () => null }));
vi.mock("@/lib/supabase", () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from: () => ({
      select: () => ({
        eq: () => ({ single: async () => ({ data: { role: "super_admin" } }) }),
      }),
    }),
  },
}));

const vacation: VacationsWithUser = {
  id: "vacation-1",
  id_user: "owner",
  revision: 4,
  approve_request: false,
  approvedby: null,
  approved_date: null,
  cancelled_at: null,
  cancelled_by: null,
  created_at: "2026-12-28T04:00:00Z",
  request_date: "2026-12-28",
  start: "2027-01-08",
  finish: "2027-01-11",
  days: 2,
  period: 2,
  user1: { num_vacations: 8 },
  users: [],
};

const workflows = [
  {
    trigger: "Cancelar",
    confirm: "Sí, cancelar",
    action: mocks.cancelVacation,
    compensatorioAction: mocks.cancelCompensatorio,
  },
  {
    trigger: "Forzar eliminación",
    confirm: "Sí, forzar eliminación",
    action: mocks.forceCancelVacation,
    compensatorioAction: mocks.forceCancelCompensatorio,
  },
];

beforeEach(() => vi.resetAllMocks());

it("muestra los días y el estado sin atribuir un saldo histórico a la solicitud", async () => {
  render(<DataTable columns={columns} data={[{ ...vacation, approve_request: true }]} />);
  await screen.findByRole("button", { name: "Forzar eliminación" });

  expect(screen.getByText("2 días")).toBeInTheDocument();
  expect(screen.getByText("Aprobado")).toBeInTheDocument();
  expect(screen.queryByRole("columnheader", { name: "Saldo" })).not.toBeInTheDocument();
});

it("explica que la cancelación forzada devuelve los días cuyo descuento está registrado", async () => {
  render(<DataTable columns={columns} data={[{ ...vacation, approve_request: true }]} />);

  fireEvent.click(await screen.findByRole("button", { name: "Forzar eliminación" }));

  expect(screen.getByRole("dialog")).toHaveAccessibleDescription(/se devolverán los días cuyo descuento esté registrado/i);
});

it.each(workflows)("$trigger envía la revisión mostrada y actualiza el historial ante un conflicto", async ({ trigger, confirm, action }) => {
  action.mockResolvedValue({ success: false, error: "La solicitud cambió.", conflict: true });
  const { rerender } = render(<DataTable columns={columns} data={[vacation]} />);

  fireEvent.click(await screen.findByRole("button", { name: trigger }));
  fireEvent.click(screen.getByRole("button", { name: confirm }));

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(action).toHaveBeenCalledWith(vacation.id, vacation.revision);
  expect(mocks.error).toHaveBeenCalledWith("La solicitud cambió.");
  expect(mocks.refresh).toHaveBeenCalledOnce();
  expect(mocks.success).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: trigger })).toBeDisabled();

  await act(async () => {
    rerender(<DataTable columns={columns} data={[{ ...vacation, revision: 5 }]} />);
  });
  expect(screen.getByRole("button", { name: trigger })).toBeEnabled();
});

it.each(workflows)("$trigger solicita otra confirmación al cambiar la revisión visible", async ({ trigger, confirm, action }) => {
  action.mockResolvedValue({ success: true });
  const { rerender } = render(<DataTable columns={columns} data={[vacation]} />);
  fireEvent.click(await screen.findByRole("button", { name: trigger }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();

  const updated = { ...vacation, revision: 5, finish: "2027-01-12" };
  await act(async () => {
    rerender(<DataTable columns={columns} data={[updated]} />);
  });

  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(action).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: trigger }));
  fireEvent.click(screen.getByRole("button", { name: confirm }));
  await waitFor(() => expect(action).toHaveBeenCalledWith(updated.id, updated.revision));
});

it.each(workflows)("$trigger conserva la cancelación de compensatorios con el id", async ({ trigger, confirm, compensatorioAction }) => {
  compensatorioAction.mockResolvedValue({ success: true });
  render(
    <>
      <CancelRequestButton requestId="compensatorio-1" ownerId="owner" isPending resource="compensatorio" />
      <SuperAdminForceCancelButton requestId="compensatorio-1" isCancelled={false} resource="compensatorio" />
    </>,
  );

  fireEvent.click(await screen.findByRole("button", { name: trigger }));
  fireEvent.click(screen.getByRole("button", { name: confirm }));

  await waitFor(() => expect(compensatorioAction).toHaveBeenCalledWith("compensatorio-1"));
  expect(mocks.refresh).not.toHaveBeenCalled();
});
