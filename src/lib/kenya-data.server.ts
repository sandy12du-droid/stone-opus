import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/** Reads one Kenya company through the signed-in user's RLS-scoped client. */
export async function readKenyaCompany(db: SupabaseClient<Database>, warehouseId: string, userId: string) {
  const result = await db.from("erp_companies").select("*").eq("warehouse_id", warehouseId).maybeSingle();
  if (result.error) throw new Error(result.error.message);
  const company = result.data;
  if (!company) return null;
  const [parties, accounts, taxes, documents, items, payments, journals, lines, audit, membership, stock, etims, comms, purchaseReceipts, bankStatements, bankLines] = await Promise.all([
    db.from("erp_parties").select("*").eq("company_id", company.id).order("name").limit(10000),
    db.from("erp_accounts").select("*").eq("company_id", company.id).order("code").limit(10000),
    db.from("erp_tax_codes").select("*").eq("company_id", company.id).order("rate", { ascending: false }),
    db.from("erp_documents").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(10000),
    db.from("erp_document_items").select("*").eq("company_id", company.id).limit(10000),
    db.from("erp_payments").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(10000),
    db.from("erp_journals").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(10000),
    db.from("erp_journal_lines").select("*").eq("company_id", company.id).limit(10000),
    db.from("erp_audit_events").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(200),
    db.from("erp_memberships").select("role").eq("company_id", company.id).eq("user_id", userId),
    db.from("erp_stock_movements").select("*").eq("company_id", company.id).eq("warehouse_id", warehouseId).order("created_at", { ascending: false }).limit(10000),
    db.from("erp_etims_submissions").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(1000),
    db.from("erp_communications").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(1000),
    db.from("erp_purchase_receipts").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(10000),
    db.from("erp_bank_statements").select("*").eq("company_id", company.id).order("created_at", { ascending: false }).limit(1000),
    db.from("erp_bank_statement_lines").select("*").eq("company_id", company.id).order("transaction_date", { ascending: false }).limit(10000),
  ]);
  for (const response of [parties, accounts, taxes, documents, items, payments, journals, lines, audit, membership, stock, etims, comms, purchaseReceipts, bankStatements, bankLines]) {
    if (response.error) throw new Error(response.error.message);
  }
  for (const response of [parties, documents, items, payments, journals, lines, purchaseReceipts, bankLines]) {
    if ((response.data?.length ?? 0) >= 1000) throw new Error("This company needs paginated reporting before additional records can be summarized safely.");
  }
  return {
    company,
    parties: parties.data ?? [], accounts: accounts.data ?? [], taxes: taxes.data ?? [],
    documents: documents.data ?? [], items: items.data ?? [], payments: payments.data ?? [],
    journals: journals.data ?? [], lines: lines.data ?? [], audit: audit.data ?? [],
    role: membership.data?.[0]?.role ?? "viewer", stock: stock.data ?? [],
    etims: etims.data ?? [], comms: comms.data ?? [],
    purchaseReceipts: purchaseReceipts.data ?? [], bankStatements: bankStatements.data ?? [], bankLines: bankLines.data ?? [],
  };
}
