import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { writeFileSync, unlinkSync, existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { vacationToday } from "../../lib/vacations/dates";

test("pagina vacaciones, recupera fallos y protege cambios de fechas, aprobaciones y saldos", async ({ page, browser }) => {
  test.skip(process.env.RUN_LOCAL_VACATION_E2E !== "1", "Usar pnpm test:vacations:local");
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  expect(url).toMatch(/^http:\/\/(localhost|127\.0\.0\.1):/);
  const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const ids: string[] = [], suffix = randomUUID(), password = `Test-${randomUUID()}!`;
  const failFile = join(process.env.LOCAL_VACATION_ARTIFACTS!, "fail-vacations");
  const accounts = [
    { email: `vac-admin-${suffix}@example.test`, name: `Vacaciones ${suffix}`, admin: "admin", role: "super_admin", is_active: true, is_diplomatic: false },
    { email: `vac-staff-${suffix}@example.test`, name: `Vacaciones ${suffix} %_\", Otro`, admin: null, is_active: true, is_diplomatic: false },
    { email: `vac-inactive-${suffix}@example.test`, name: `Vacaciones ${suffix} inactivo`, admin: null, is_active: false, is_diplomatic: false },
    { email: `vac-diplomat-${suffix}@example.test`, name: `Vacaciones ${suffix} diplomático`, admin: null, is_active: true, is_diplomatic: true },
  ];
  const today = vacationToday();
  async function login(target: Page, email: string) {
    await target.goto("/login");
    await target.getByLabel("Email", { exact: true }).fill(email);
    await target.getByLabel("Contraseña", { exact: true }).fill(password);
    await target.getByRole("button", { name: "Ingresar", exact: true }).click();
    await expect(target).toHaveURL("http://localhost:3000/");
  }
  try {
    for (const account of accounts) {
      const result = await test.step("Crear cuenta temporal", () => admin.auth.admin.createUser({ email: account.email, password, email_confirm: true }));
      expect(result.error).toBeNull(); ids.push(result.data.user!.id);
      appendFileSync(join(process.env.LOCAL_VACATION_ARTIFACTS!, "fixture-ids"), `${result.data.user!.id}\n`, { mode: 0o600 });
      expect((await admin.from("users").update({ ...account, num_vacations: 10, provisioning_status: "ready", invitation_status: "accepted" }).eq("id", result.data.user!.id)).error).toBeNull();
    }
    const rows = ids.flatMap((id, owner) => Array.from({ length: owner === 0 ? 26 : 1 }, () => ({
      id_user: id, request_date: today, start: today, finish: today, days: 1, approve_request: true,
    })));
    expect((await admin.from("vacations").insert(rows)).error).toBeNull();
    expect((await admin.from("vacations").insert({ id_user: ids[1], request_date: today, start: today, finish: today, days: 1, approve_request: null })).error).toBeNull();
    await test.step("Ingresar como administrador", () => login(page, accounts[0].email));
    await test.step("Abrir vacaciones filtradas", () => page.goto(`/vacaciones?user=${encodeURIComponent(suffix)}`));
    await expect(page.getByText("28 solicitudes encontradas", { exact: true })).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(25);
    const days = page.getByText(/^Días Aprobados \(/).locator("..");
    await expect(days).toContainText("27 días");
    await expect(page.getByText("Vacaciones Activas", { exact: true }).locator("..")).toContainText("27");
    await page.getByRole("button", { name: "Siguiente", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Página" })).toHaveText("Página 2 de 2");
    await expect(page.locator("tbody tr")).toHaveCount(3);
    await expect(days).toContainText("27 días");
    await expect(page.locator("tbody")).not.toContainText("inactivo");
    await expect(page.locator("tbody")).not.toContainText("diplomático");
    await expect(page.locator("tbody")).toContainText(`${today.slice(8)}/${today.slice(5,7)}/${today.slice(0,4)}`);
    if (process.env.LOCAL_VACATION_SCREENSHOT) await page.locator("main").screenshot({ path: process.env.LOCAL_VACATION_SCREENSHOT, caret: "initial" });
    await page.getByLabel("Usuario", { exact: true }).fill(accounts[1].name);
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByText("2 solicitudes encontradas", { exact: true })).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(2);
    await page.getByLabel("Estado", { exact: true }).selectOption("pending");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByText("1 solicitudes encontradas", { exact: true })).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(1);
    await expect(page.locator("tbody")).toContainText("Pendiente");
    await page.getByLabel("Usuario", { exact: true }).fill(`sin-resultados-${suffix}`);
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByText("0 solicitudes encontradas", { exact: true })).toBeVisible();
    await expect(page.getByText("No hay solicitudes de vacaciones", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Limpiar", exact: true }).click();
    await expect(page).toHaveURL("http://localhost:3000/vacaciones");

    // Only the isolated server transport fails. No database schema or shared data is changed.
    writeFileSync(failFile, "fail", { mode: 0o600 });
    await page.reload();
    const errorAlert = page.getByRole("alert").filter({ hasText: "No se pudieron cargar las vacaciones" });
    await expect(errorAlert).toBeVisible();
    await expect(page.getByText("No hay solicitudes de vacaciones", { exact: true })).toHaveCount(0);
    unlinkSync(failFile);
    await page.getByRole("button", { name: "Reintentar", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Personal administrativo activo" })).toBeVisible();
    await expect(errorAlert).toHaveCount(0);

    const context = await browser.newContext({ timezoneId: "America/Los_Angeles" });
    try {
      const staff = await context.newPage(); await login(staff, accounts[1].email);
      await staff.goto("/vacaciones");
      await expect(staff.getByText("2 solicitudes encontradas", { exact: true })).toBeVisible();
      await expect(staff.locator("tbody tr")).toHaveCount(2);
      if (process.env.LOCAL_HISTORY_SCREENSHOT) {
        const names = ["Administración de prueba", "Personal de prueba"];
        for (const index of [0, 1]) {
          const name = names[index];
          expect((await admin.from("users").update({ name }).eq("id", ids[index])).error).toBeNull();
          accounts[index].name = name;
        }
      }
      const reviewed = await admin.from("vacations").select("id").eq("id_user", ids[1]).is("approve_request", null).single();
      expect(reviewed.error).toBeNull();
      const id = reviewed.data!.id;
      const asUser = async (index: number) => {
        const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
        expect((await client.auth.signInWithPassword({ email: accounts[index].email, password })).error).toBeNull();
        return client;
      };
      const reviewer = await asUser(0);
      const owner = await asUser(1);
      const approval = { p_vacation_id: id, p_user_id: ids[1], p_days: 1, p_revision: 0 };
      const edit = { p_id: id, p_revision: 0, p_start: "2090-02-01", p_finish: "2090-02-01", p_days: 1, p_operation: "edit" };
      expect((await reviewer.rpc("change_vacation_dates", edit)).error?.message).toContain("NOT_AUTHORIZED");
      await test.step("Una solicitud cancelada no se puede editar ni aprobar", async () => {
        const cancelled = await admin.from("vacations").insert({
          id_user: ids[1], start: today, finish: today, request_date: today, days: 1, approve_request: false,
        }).select("id").single();
        expect(cancelled.error).toBeNull();
        const cancelledId = cancelled.data!.id;
        expect((await owner.rpc("cancel_own_vacation", { p_vacation_id: cancelledId })).error?.code).toBe("PGRST202");
        expect((await owner.rpc("cancel_own_vacation", { p_vacation_id: cancelledId, p_revision: 0 })).error).toBeNull();
        expect((await owner.rpc("change_vacation_dates", { ...edit, p_id: cancelledId })).error?.message).toContain("VACATION_CHANGED");
        expect((await reviewer.rpc("approve_vacation_with_grants", { ...approval, p_vacation_id: cancelledId })).error?.message).toContain("VACATION_CHANGED");
      });
      const balance = async () => (await admin.from("users").select("num_vacations").eq("id", ids[1]).single()).data?.num_vacations;
      const changePeriod = async (button: string, date: string, save: string) => {
        await staff.getByRole("button", { name: button, exact: true }).click();
        const dialog = staff.getByRole("dialog");
        if (button === "Cambiar fechas") {
          await expect(dialog.getByText(/Las fechas coinciden con otra solicitud/)).toBeVisible();
        }
        await dialog.getByLabel("Inicio").fill(date);
        await dialog.getByLabel("Fin inclusive").fill(date);
        await expect(dialog.getByText(/Las fechas coinciden con otra solicitud/)).toHaveCount(0);
        await dialog.getByRole("checkbox").check();
        if (process.env.LOCAL_CHANGE_SCREENSHOT) await dialog.screenshot({ path: process.env.LOCAL_CHANGE_SCREENSHOT.replace(".png", date + ".png") });
        await dialog.getByRole("button", { name: save }).click();
        await expect(dialog).toBeHidden();
      }
      await staff.setViewportSize({ width: 390, height: 844 });
      await changePeriod("Cambiar fechas", "2090-02-01", "Guardar cambios");
      await expect(staff.locator("tbody")).toContainText("01/02/2090");
      expect(await balance()).toBe(10);
      expect((await reviewer.rpc("approve_vacation_with_grants", approval)).error?.message).toContain("VACATION_CHANGED");
      expect((await owner.rpc("change_vacation_dates", edit)).error?.message).toContain("VACATION_CHANGED");
      expect((await owner.rpc("cancel_own_vacation", { p_vacation_id: id, p_revision: 0 })).error?.message).toContain("VACATION_CHANGED");
      const current = { ...approval, p_revision: 1 };
      expect((await reviewer.rpc("approve_vacation_with_grants", current)).error).toBeNull();
      expect((await reviewer.rpc("approve_vacation_with_grants", current)).error).toBeTruthy();
      expect(await balance()).toBe(9);
      await test.step("La aprobación impide la edición directa y conserva los días descontados", async () => {
        const approved = { ...edit, p_revision: 2, p_finish: "2090-02-02", p_days: 2 };
        expect((await owner.rpc("change_vacation_dates", approved)).error?.message).toContain("VACATION_CHANGED");
        expect((await owner.rpc("change_vacation_dates", { ...approved, p_operation: "propose" })).error?.message).toContain("VACATION_CHANGED");
        expect(await balance()).toBe(9);
      });
      await staff.reload();
      await expect(staff.locator("tbody tr")).toHaveCount(2);
      await changePeriod("Proponer cambio", "2090-03-02", "Enviar propuesta");
      await expect(staff.getByText("Retirar propuesta")).toBeVisible();
      const period = async () => (await admin.from("vacations").select("start").eq("id", id).single()).data?.start;
      expect(await period()).toBe("2090-02-01");
      await test.step("Solo un revisor puede decidir sobre la propuesta vigente", async () => {
        const accept = { p_id: id, p_revision: 3, p_operation: "accept" };
        expect((await owner.rpc("change_vacation_dates", accept)).error?.message).toContain("NOT_AUTHORIZED");
        expect((await reviewer.rpc("change_vacation_dates", { ...accept, p_revision: 2 })).error?.message).toContain("VACATION_CHANGED");
        expect(await period()).toBe("2090-02-01");
      });
      await page.goto("/");
      await expect(page.getByRole("region", { name: "Cambios de fechas por revisar" })).toContainText(accounts[1].name);
      await page.goto(`/vacaciones/${ids[1]}`);
      await page.getByRole("button", { name: "Aprobar cambio" }).click();
      await expect(page.locator("tbody")).toContainText("02/03/2090");
      expect(await period()).toBe("2090-03-02");
      expect(await balance()).toBe(9);
      await expect(page.getByRole("heading", { name: "Cambio aprobado" })).toBeVisible();
      const outsider = await asUser(3);
      const hidden = await outsider.rpc("vacation_change_history", { p_owner_id: ids[1] });
      expect(hidden.error).toBeNull();
      expect(hidden.data).toEqual([]);
      const notices = await admin.from("dev_email_outbox").select("html_body,triggered_by_user_id")
        .in("triggered_by_user_id", ids).eq("template_name", "VacationDatesChanged");
      expect(notices.error).toBeNull();
      for (const actor of [ids[0], ids[1]]) {
        expect(notices.data?.filter(mail => mail.triggered_by_user_id === actor &&
          mail.html_body.includes("01/02/2090") && mail.html_body.includes("02/03/2090"))).toHaveLength(1);
      }
      const propose = { ...edit, p_operation: "propose", p_revision: 4 };
      expect((await owner.rpc("change_vacation_dates", propose)).error).toBeNull();
      expect((await owner.rpc("change_vacation_dates", { p_id: id, p_revision: 5, p_operation: "withdraw" })).error).toBeNull();
      expect((await owner.rpc("change_vacation_dates", { ...propose, p_revision: 6 })).error).toBeNull();
      expect((await reviewer.rpc("change_vacation_dates", { p_id: id, p_revision: 7, p_operation: "reject" })).error).toBeNull();
      expect(await period()).toBe("2090-03-02");
      const grants = await admin.from("vacation_grants").insert([today, "2090-12-31"].map(expires_on => ({
        user_id: ids[1], granted_on: today, expires_on, days_granted: 1, days_remaining: 1,
        service_band: "6_months", rule_type: "manual",
      })));
      expect(grants.error).toBeNull();
      const extra = await admin.from("vacations").insert({ id_user: ids[1], start: today, finish: today,
        request_date: today, days: 1, approve_request: false }).select("id").single();
      expect(extra.error).toBeNull();
      const parallel = await Promise.all(["2091-03-01", "2091-03-02"].map(date =>
        owner.rpc("change_vacation_dates", { ...edit, p_id: extra.data!.id, p_start: date, p_finish: date })));
      expect(parallel.filter(result => !result.error)).toHaveLength(1);
      expect(parallel.find(result => result.error)?.error?.message).toContain("VACATION_CHANGED");
      expect((await reviewer.rpc("approve_vacation_with_grants", { ...current, p_vacation_id: extra.data!.id })).error).toBeNull();
      const remaining = await admin.from("vacation_grants").select("days_remaining").eq("user_id", ids[1]).order("expires_on");
      expect(remaining.data?.map(row => row.days_remaining)).toEqual([0, 1]);
      expect(await balance()).toBe(9);
      await test.step("Ver el historial móvil y devolver cada descuento una sola vez", async () => {
        await staff.goto(`/vacaciones/${ids[1]}`);
        const history = staff.getByRole("region", { name: "Historial de cambios de fechas" });
        await expect(history.getByRole("listitem")).toHaveCount(8);
        await expect(history.getByRole("heading", { name: "Cambio rechazado" })).toBeVisible();
        if (process.env.LOCAL_HISTORY_SCREENSHOT) {
          await staff.setViewportSize({ width: 390, height: 2100 });
          await history.screenshot({ path: process.env.LOCAL_HISTORY_SCREENSHOT, style: "nextjs-portal { display: none }" });
          await staff.setViewportSize({ width: 390, height: 844 });
        }
        const force = (p_id: string, p_revision: number) =>
          reviewer.rpc("super_admin_force_cancel_vacation", { p_id, p_revision });
        expect((await owner.rpc("super_admin_force_cancel_vacation", { p_id: id, p_revision: 8 })).error?.message).toContain("NOT_AUTHORIZED");
        expect((await force(id, 7)).error?.message).toContain("VACATION_CHANGED");
        expect(await balance()).toBe(9);
        const attempts = await Promise.all([force(id, 8), force(id, 8)]);
        expect(attempts.filter(r => !r.error)).toHaveLength(1);
        expect(attempts.find(r => r.error)?.error?.message).toContain("ALREADY_CANCELLED");
        expect(await balance()).toBe(10);
        expect((await force(extra.data!.id, 2)).error).toBeNull();
        expect((await force(extra.data!.id, 2)).error?.message).toContain("ALREADY_CANCELLED");
        const restored = await admin.from("vacation_grants").select("days_remaining").eq("user_id", ids[1]);
        expect(restored.data?.map(r => r.days_remaining)).toEqual([1, 1]);
        const historical = await admin.from("vacations").select("id").eq("id_user", ids[1]).is("cancelled_at", null).single();
        expect(historical.error).toBeNull();
        expect((await force(historical.data!.id, 0)).error).toBeNull();
        expect(await balance()).toBe(10);
      });
      await test.step("Ni un administrador puede resolver su propio traslado", async () => {
        const own = await admin.from("vacations").insert({
          id_user: ids[0], request_date: today, start: "2090-05-01", finish: "2090-05-01", days: 1, approve_request: true,
        }).select("id").single();
        expect(own.error).toBeNull();
        const p_id = own.data!.id;
        expect((await reviewer.rpc("change_vacation_dates", { ...edit, p_id, p_operation: "propose" })).error).toBeNull();
        for (const p_operation of ["accept", "reject"]) {
          const decision = await reviewer.rpc("change_vacation_dates", { p_id, p_revision: 1, p_operation });
          expect(decision.error?.message).toContain("NOT_AUTHORIZED");
        }
        expect((await reviewer.rpc("change_vacation_dates", { p_id, p_revision: 1, p_operation: "withdraw" })).error).toBeNull();
      });
      await test.step("Un saldo insuficiente conserva la solicitud y las dos fuentes de días", async () => {
        const large = await admin.from("vacations").insert({
          id_user: ids[1], request_date: today, start: "2091-05-01", finish: "2091-05-30", days: 30, approve_request: false,
        }).select("id").single();
        expect(large.error).toBeNull();
        const rejected = await reviewer.rpc("approve_vacation_with_grants", {
          ...approval, p_vacation_id: large.data!.id, p_days: 30,
        });
        expect(rejected.error?.message).toContain("INSUFFICIENT_GRANT_BALANCE");
        expect(await balance()).toBe(10);
        const unchanged = await admin.from("vacations").select("approve_request,revision").eq("id", large.data!.id).single();
        expect(unchanged.data).toEqual({ approve_request: false, revision: 0 });
        const untouched = await admin.from("vacation_grants").select("days_remaining").eq("user_id", ids[1]);
        expect(untouched.data?.map(r => r.days_remaining)).toEqual([1, 1]);
      });
      await staff.goto(`/vacaciones?user=${encodeURIComponent(accounts[0].email)}&page=999`);
      await expect(staff.getByText("0 solicitudes encontradas", { exact: true })).toBeVisible();
    } finally { await context.close(); }
  } finally {
    if (existsSync(failFile)) unlinkSync(failFile);
    if (ids.length) expect.soft((await admin.from("dev_email_outbox").delete().in("triggered_by_user_id", ids)).error).toBeNull();
    if (ids.length) expect.soft((await admin.from("vacations").delete().in("id_user", ids)).error).toBeNull();
    if (ids.length) expect.soft((await admin.from("vacation_grants").delete().in("user_id", ids)).error).toBeNull();
    for (const id of ids) {
      expect.soft((await admin.from("users").delete().eq("id", id)).error).toBeNull();
      expect.soft((await admin.auth.admin.deleteUser(id)).error).toBeNull();
    }
  }
});
