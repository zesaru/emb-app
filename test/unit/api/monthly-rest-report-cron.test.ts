import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/cron/monthly-rest-report/[run]/route";
import { scheduledRestReportRun } from "@/lib/reporting/monthly-rest-report";
import { sendOrCaptureEmail } from "@/lib/email/dev-email-outbox";

const storage = vi.hoisted(() => ({
  files: new Set<string>(),
  upload: vi.fn(),
  exists: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => ({
    storage: {
      getBucket: async () => ({ data: { public: false }, error: null }),
      from: () => storage,
    },
  }),
}));

vi.mock("@/lib/reporting/monthly-rest-report", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/reporting/monthly-rest-report")>();
  return {
    ...original,
    loadMonthlyRestReport: vi.fn(async () => [{ id: "staff-1", name: "Colaboradora de prueba" }]),
    listMonthlyRestReportRecipients: vi.fn(async () => ["diplomatico@embperujapan.org"]),
  };
});

vi.mock("@/lib/email/dev-email-outbox", () => ({ sendOrCaptureEmail: vi.fn() }));

const date = "2026-11-30";
const preview = new Date(`${date}T05:30:00Z`);
const delivery = new Date(`${date}T06:30:00Z`);

function call(run: "preview" | "delivery", authorization = "Bearer cron-test") {
  return GET(new Request(`https://emb.example/api/cron/monthly-rest-report/${run}`, {
    headers: { Authorization: authorization },
  }), { params: Promise.resolve({ run }) });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(preview);
  vi.stubEnv("CRON_SECRET", "cron-test");
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("EMAIL_TEST_MODE", "false");
  vi.stubEnv("EMAIL_DELIVERY_ENABLED", "true");
  storage.files.clear();
  storage.exists.mockImplementation(async (key: string) => ({ data: storage.files.has(key) }));
  storage.upload.mockImplementation(async (key: string) => {
    if (storage.files.has(key)) return { error: new Error("duplicate") };
    storage.files.add(key);
    return { error: null };
  });
  vi.mocked(sendOrCaptureEmail).mockResolvedValue({ success: true, deliveryMode: "sent" });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("horario mensual en Tokio", () => {
  it("habilita la prueba única y el envío a partir de sus horas respectivas", () => {
    expect(scheduledRestReportRun(new Date(`${date}T05:29:59Z`), "preview")).toBeNull();
    expect(scheduledRestReportRun(preview, "preview")).toBe(date);
    expect(scheduledRestReportRun(preview, "delivery")).toBeNull();
    expect(scheduledRestReportRun(delivery, "delivery")).toBe(date);
    expect(scheduledRestReportRun(delivery, "preview")).toBeNull();
    expect(scheduledRestReportRun(new Date("2027-11-30T05:30:00Z"), "preview")).toBeNull();
  });

  it("solo envía en el último día local, incluido febrero bisiesto", () => {
    expect(scheduledRestReportRun(new Date("2028-02-28T06:30:00Z"), "delivery")).toBeNull();
    expect(scheduledRestReportRun(new Date("2028-02-29T06:30:00Z"), "delivery")).toBe("2028-02-29");
    expect(scheduledRestReportRun(new Date("2026-12-31T06:30:00Z"), "delivery")).toBe("2026-12-31");
  });
});

describe("envío del informe mensual", () => {
  it("rechaza accesos sin autorización y se detiene si está activo el modo de pruebas", async () => {
    expect((await call("preview", "")).status).toBe(401);
    vi.stubEnv("EMAIL_TEST_MODE", "true");
    vi.setSystemTime(delivery);
    expect((await call("delivery")).status).toBe(503);
    expect(storage.upload).not.toHaveBeenCalled();
    expect(sendOrCaptureEmail).not.toHaveBeenCalled();
  });

  it("allows a scoped recovery proof for today's preview without forwarding to test recipients", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "role-test");
    vi.stubEnv("EMAIL_TEST_MODE", "true");
    const proof = createHmac("sha256", "role-test")
      .update(`emb-app:monthly-rest-report:recover:${date}:preview`).digest("hex");
    const recover = (run: "preview" | "delivery") => POST(new Request(`https://emb.example/api/cron/monthly-rest-report/${run}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${proof}` },
    }), { params: Promise.resolve({ run }) });

    expect((await recover("delivery")).status).toBe(403);
    expect((await recover("preview")).status).toBe(200);
    expect(sendOrCaptureEmail).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      to: ["cmurillo@embperujapan.org"],
    }));
  });

  it("reserva una sola prueba simultánea, seguida por el envío al directorio", async () => {
    const previews = await Promise.all([call("preview"), call("preview")]);
    const outcomes = await Promise.all(previews.map((response) => response.json()));
    expect(outcomes).toContainEqual({ sent: true, recipientCount: 1 });
    expect(outcomes).toContainEqual({ sent: false, reason: "already_claimed" });
    expect(sendOrCaptureEmail).toHaveBeenNthCalledWith(1, expect.objectContaining({
      to: ["cmurillo@embperujapan.org"],
      subject: expect.stringMatching(/^\[PRUEBA\]/),
    }));

    vi.setSystemTime(delivery);
    expect(await (await call("delivery")).json()).toEqual({ sent: true, recipientCount: 1 });
    expect(sendOrCaptureEmail).toHaveBeenNthCalledWith(2, expect.objectContaining({
      to: ["diplomatico@embperujapan.org"],
      subject: expect.stringMatching(/^Informe mensual/),
    }));
  });

  it("bloquea el primer envío general si la prueba falló y evita repetir un resultado incierto", async () => {
    vi.mocked(sendOrCaptureEmail).mockRejectedValueOnce(new Error("respuesta incierta"));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await call("preview")).status).toBe(500);
      expect(await (await call("preview")).json()).toEqual({ sent: false, reason: "already_claimed" });
      vi.setSystemTime(delivery);
      expect((await call("delivery")).status).toBe(409);
      expect(sendOrCaptureEmail).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});
