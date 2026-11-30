import { resolveEmailRecipients } from "@/components/email/utils/email-config";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { normalizeUserRow } from "@/lib/users/user-mappers";

const ambassadorPosition = /^embajador(?:a)?(?:\s+extraordinari[oa](?:\s+y\s+plenipotenciari[oa])?)?$/i;

export async function getApprovalEmailRecipients(contextUserEmail?: string | null) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("users")
    .select("id,email,admin,role,is_active,position");

  if (error || !data) {
    throw new Error(`No se pudo obtener la lista de administradores: ${error?.message ?? "sin datos"}`);
  }

  const users = data.map(normalizeUserRow);
  const missionHeads = new Set(users
    .filter((user) => ambassadorPosition.test(user.position?.trim() ?? ""))
    .map((user) => user.email.trim().toLowerCase()));
  const canReceive = (email: string) => Boolean(email.trim()) && !missionHeads.has(email.trim().toLowerCase());
  const admins = users
    .filter((user) => user.isActive && (user.role === "admin" || user.role === "super_admin"))
    .map((user) => user.email)
    .filter(canReceive);

  // Apply the exclusion again after test-mode routing, which can replace the recipients.
  const resolved = resolveEmailRecipients(admins, contextUserEmail);
  return {
    adminCount: admins.length,
    recipients: (Array.isArray(resolved) ? resolved : [resolved]).filter(canReceive),
  };
}
