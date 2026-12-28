import { StrictMode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CompleteInvitePage from "@/app/auth/complete-invite/page";

const mocks = vi.hoisted(() => ({
  router: { replace: vi.fn(), refresh: vi.fn() },
  auth: { setSession: vi.fn(), getUser: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("@/utils/supabase/client", () => ({ createClient: () => ({ auth: mocks.auth }) }));

afterEach(() => {
  window.history.replaceState(null, "", "/");
  vi.resetAllMocks();
});

it("activa la sesión y navega a bienvenida sin refrescar la ruta de invitación", async () => {
  window.history.replaceState(null, "", "/auth/complete-invite#access_token=test&refresh_token=fixture");
  mocks.auth.setSession.mockResolvedValue({ error: null });
  render(<StrictMode><CompleteInvitePage /></StrictMode>);
  await waitFor(() => expect(mocks.router.replace).toHaveBeenCalledWith("/welcome"));
  expect(mocks.auth.setSession).toHaveBeenCalledOnce();
  expect(mocks.auth.getUser).not.toHaveBeenCalled();
  expect(window.location.hash).toBe("");
  expect(mocks.router.refresh).not.toHaveBeenCalled();
});

it("sin sesión válida muestra error y no abre bienvenida", async () => {
  mocks.auth.getUser.mockResolvedValue({ data: { user: null }, error: null });
  render(<CompleteInvitePage />);
  expect(await screen.findByRole("alert")).toHaveTextContent("No se pudo activar");
  expect(mocks.router.replace).not.toHaveBeenCalled();
});
