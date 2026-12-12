import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const kind = z.enum(["", "invoice", "sales_order", "expense", "refund", "stock", "ledger", "credit_note", "bill", "purchase_order"]);
const date = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const fields = z.object({
  company_id: z.string().uuid(), name: z.string().trim().min(1).max(80),
  query: z.string().max(200), record_kind: kind, from_date: date, to_date: date,
}).refine(v => !v.from_date || !v.to_date || v.from_date <= v.to_date, { message: "From date must not be after To date" });
const row = (v: z.infer<typeof fields>, userId: string) => ({
  company_id: v.company_id, user_id: userId, name: v.name, query: v.query,
  record_kind: v.record_kind, from_date: v.from_date || null, to_date: v.to_date || null,
});

export const listKenyaSavedViews = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ company_id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.from("erp_saved_views").select("*").eq("company_id", data.company_id).eq("user_id", context.userId).order("updated_at", { ascending: false }).limit(100);
    if (r.error) throw new Error(r.error.message);
    return r.data;
  });

export const saveKenyaSavedView = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(fields.extend({ id: z.string().uuid().optional() }))
  .handler(async ({ data, context }) => {
    const values = row(data, context.userId);
    const query = data.id
      ? context.supabase.from("erp_saved_views").update({ ...values, updated_at: new Date().toISOString() }).eq("id", data.id).eq("company_id", data.company_id).eq("user_id", context.userId)
      : context.supabase.from("erp_saved_views").insert(values);
    const r = await query.select("*").single();
    if (r.error) throw new Error(r.error.code === "23505" ? "You already have a view with this name." : r.error.message);
    return r.data;
  });

export const deleteKenyaSavedView = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), company_id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.from("erp_saved_views").delete().eq("id", data.id).eq("company_id", data.company_id).eq("user_id", context.userId);
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });
