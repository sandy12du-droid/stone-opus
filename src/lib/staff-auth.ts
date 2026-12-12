import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/** Verify through the caller's RLS-scoped client before any privileged mutation. */
export async function assertStaff(db: SupabaseClient<Database>, userId: string) {
  const { data, error } = await db.rpc("is_staff", { _user_id: userId });
  if (error) throw new Error("Could not verify staff access.");
  if (!data) throw new Error("An assigned staff role is required for this action.");
}
