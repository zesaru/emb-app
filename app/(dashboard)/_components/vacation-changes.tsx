import { createClient } from "@/utils/supabase/server";
import { ChangePanel } from "./change-dates-button";

export async function VacationChanges({ viewer, owner, children }: {
  viewer: string; owner?: string; children: React.ReactNode;
}) {
  const client = await createClient();
  const query = client.rpc("pending_vacation_changes");
  const { data, error } = await (owner ? query.eq("owner_id", owner) : query);
  if (error || !data) throw new Error("No se pudieron cargar las propuestas de vacaciones.");
  return <ChangePanel viewer={viewer} proposals={data}>{children}</ChangePanel>;
}
