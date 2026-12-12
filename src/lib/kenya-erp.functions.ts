import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const readKenya = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ warehouseId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { readKenyaCompany } = await import("@/lib/kenya-data.server");
    return readKenyaCompany(context.supabase, data.warehouseId, context.userId);
  });

const text = z.string().trim().max(500);
export const saveKenyaParty = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid().optional(), company_id: z.string().uuid(), kind: z.enum(["customer", "supplier"]), name: text.min(1), company_name: text, kra_pin: text, phone: text, whatsapp: text, email: z.union([z.literal(""), z.email()]), address: text, city: text, county: text, contact_person: text, credit_limit: z.number().min(0), payment_terms: z.number().int().min(0).max(365), currency: z.string().regex(/^[A-Z]{3}$/), customer_type: text, bank_details: text, notes: text, vat_registered: z.boolean() }))
  .handler(async ({ data, context }) => {
    const { id, ...row } = data;
    const query = id ? context.supabase.from("erp_parties").update(row).eq("id", id).eq("company_id", row.company_id) : context.supabase.from("erp_parties").insert(row);
    const result = await query.select("id").single();
    if (result.error) throw new Error(result.error.message);
    return result.data;
  });
const rpcError = (e: { message: string } | null) => { if (e) throw new Error(e.message); };
const invoiceItem = z.object({ description: text.min(1), stock_item: text, quantity: z.number().positive(), unit: z.string().trim().min(1).max(20), unit_price: z.number().min(0), discount: z.number().min(0), tax_code_id: z.string().uuid() });
export const createKenyaInvoice = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ company_id: z.string().uuid(), party_id: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), notes: z.string().max(2000), items: z.array(invoiceItem).min(1).max(100) }))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.rpc("erp_create_invoice", { p_company: data.company_id, p_party: data.party_id, p_date: data.date, p_due: data.due, p_notes: data.notes, p_items: data.items });
    rpcError(r.error); return { id: r.data as string };
  });
export const postKenyaInvoice = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ document_id: z.string().uuid() }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_post_invoice", { p_document: data.document_id }); rpcError(r.error); return { journal: r.data as string }; });
export const recordKenyaPayment = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ document_id: z.string().uuid(), account_id: z.string().uuid(), amount: z.number().positive(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), reference: text.min(1) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_record_payment", { p_document: data.document_id, p_account: data.account_id, p_amount: Math.round(data.amount * 100) / 100, p_date: data.date, p_reference: data.reference }); rpcError(r.error); return { id: r.data as string }; });
export const recordKenyaStock = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ company_id: z.string().uuid(), kind: z.enum(["receipt", "transfer", "adjustment"]), item: text.min(1).max(200), unit: z.string().trim().min(1).max(20), quantity: z.number().refine(n => n !== 0), unit_cost: z.number().min(0), from_bin: text, to_bin: text, reference: text, reason: text, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.rpc("erp_record_stock_movement", { p_company: data.company_id, p_kind: data.kind, p_item: data.item, p_unit: data.unit, p_quantity: data.quantity, p_unit_cost: data.unit_cost, p_from: data.from_bin, p_to: data.to_bin, p_reference: data.reference, p_reason: data.reason, p_date: data.date });
    rpcError(r.error); return { id: r.data as string };
  });
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const createKenyaPurchaseOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ company_id: z.string().uuid(), party_id: z.string().uuid(), date: isoDate, due: isoDate, notes: z.string().max(2000), items: z.array(invoiceItem).min(1).max(100) }))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.rpc("erp_create_purchase_order", { p_company: data.company_id, p_party: data.party_id, p_date: data.date, p_due: data.due, p_notes: data.notes, p_items: data.items });
    rpcError(r.error); return { id: r.data as string };
  });
export const receiveKenyaPurchaseOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ document_id: z.string().uuid(), supplier_ref: text.min(1), date: isoDate, bin: text }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_receive_purchase_order", { p_po: data.document_id, p_supplier_ref: data.supplier_ref, p_date: data.date, p_bin: data.bin }); rpcError(r.error); return { id: r.data as string }; });
export const receiveKenyaPurchaseDelivery = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ document_id: z.string().uuid(), delivery_note: text.min(1).max(200), date: isoDate, bin: text.max(200) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_receive_purchase_delivery", { p_po: data.document_id, p_delivery_note: data.delivery_note, p_date: data.date, p_bin: data.bin }); rpcError(r.error); return { id: r.data as string }; });
export const createKenyaMatchedBill = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ document_id: z.string().uuid(), supplier_ref: text.min(1).max(200), date: isoDate, due: isoDate }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_create_matched_bill", { p_po: data.document_id, p_supplier_ref: data.supplier_ref, p_date: data.date, p_due: data.due }); rpcError(r.error); return { id: r.data as string }; });
export const postKenyaPurchaseBill = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ document_id: z.string().uuid() }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_post_matched_purchase_bill", { p_bill: data.document_id }); rpcError(r.error); return { journal: r.data as string }; });
export const creditKenyaInvoice = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ document_id: z.string().uuid(), reason: text.min(1), date: isoDate }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_credit_invoice", { p_invoice: data.document_id, p_reason: data.reason, p_date: data.date }); rpcError(r.error); return { id: r.data as string }; });


const docItems = z.array(invoiceItem).min(1).max(100);
export const createKenyaSalesOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ company_id: z.string().uuid(), party_id: z.string().uuid(), date: isoDate, due: isoDate, notes: z.string().max(2000), items: docItems }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_create_sales_order", { p_company: data.company_id, p_party: data.party_id, p_date: data.date, p_due: data.due, p_notes: data.notes, p_items: data.items }); rpcError(r.error); return { id: r.data as string }; });
export const convertKenyaSalesOrder = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ document_id: z.string().uuid(), date: isoDate }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_convert_sales_order", { p_order: data.document_id, p_date: data.date }); rpcError(r.error); return { id: r.data as string }; });
export const createKenyaExpense = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ company_id: z.string().uuid(), party_id: z.string().uuid().nullable(), date: isoDate, reference: text, notes: z.string().max(2000), items: docItems }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_create_expense", { p_company: data.company_id, p_party: data.party_id as string, p_date: data.date, p_reference: data.reference, p_notes: data.notes, p_items: data.items }); rpcError(r.error); return { id: r.data as string }; });
export const postKenyaExpense = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ document_id: z.string().uuid(), account_id: z.string().uuid() }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_post_expense", { p_document: data.document_id, p_account: data.account_id }); rpcError(r.error); return { id: r.data as string }; });
export const refundKenyaCustomer = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ document_id: z.string().uuid(), account_id: z.string().uuid(), amount: z.number().positive(), date: isoDate, reference: text.min(1) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_refund_customer", { p_credit_note: data.document_id, p_account: data.account_id, p_amount: Math.round(data.amount * 100) / 100, p_date: data.date, p_reference: data.reference }); rpcError(r.error); return { id: r.data as string }; });
export const requestKenyaApproval = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ document_id: z.string().uuid() }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_request_approval", { p_document: data.document_id }); rpcError(r.error); return { ok: true }; });
export const decideKenyaApproval = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ document_id: z.string().uuid(), approve: z.boolean(), note: z.string().max(500) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_decide_approval", { p_document: data.document_id, p_approve: data.approve, p_note: data.note }); rpcError(r.error); return { ok: true }; });
export const saveKenyaTaxCode = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ company_id: z.string().uuid(), id: z.string().uuid().nullable(), name: z.string().trim().min(1).max(80), rate: z.number().min(0).max(100), treatment: z.enum(["standard", "zero", "exempt", "non_vat", "custom"]) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_save_tax_code", { p_company: data.company_id, p_id: data.id as string, p_name: data.name, p_rate: data.rate, p_treatment: data.treatment }); rpcError(r.error); return { id: r.data as string }; });
export const saveKenyaControls = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ company_id: z.string().uuid(), etims_mode: z.enum(["disabled", "test"]), threshold: z.number().min(0) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_save_controls", { p_company: data.company_id, p_etims_mode: data.etims_mode, p_threshold: data.threshold }); rpcError(r.error); return { ok: true }; });
export const validateKenyaEtims = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ document_id: z.string().uuid() }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_etims_test_validate", { p_document: data.document_id }); rpcError(r.error); return { id: r.data as string }; });
export const logKenyaCommunication = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ document_id: z.string().uuid(), channel: z.enum(["email", "whatsapp"]), recipient: z.string().trim().min(3).max(200), status: z.enum(["opened_in_app", "confirmed_sent", "failed"]), note: z.string().max(500) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_log_communication", { p_document: data.document_id, p_channel: data.channel, p_recipient: data.recipient, p_status: data.status, p_note: data.note }); rpcError(r.error); return { id: r.data as string }; });
const bankLine = z.object({ date: isoDate, reference: text.max(200), description: text.min(1).max(500), amount: z.number().finite().refine(n => n !== 0) });
export const importKenyaBankStatement = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ company_id: z.string().uuid(), account_id: z.string().uuid(), name: z.string().trim().min(1).max(120), start: isoDate, end: isoDate, opening: z.number().finite(), closing: z.number().finite(), lines: z.array(bankLine).min(1).max(5000) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_import_bank_statement", { p_company: data.company_id, p_account: data.account_id, p_name: data.name, p_start: data.start, p_end: data.end, p_opening: data.opening, p_closing: data.closing, p_lines: data.lines }); rpcError(r.error); return { id: r.data as string }; });
export const reconcileKenyaBankLine = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ line_id: z.string().uuid(), payment_id: z.string().uuid().nullable(), document_id: z.string().uuid().nullable() }).refine(v => (v.payment_id === null) !== (v.document_id === null), "Choose one book transaction"))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_reconcile_statement_line", { p_line: data.line_id, p_payment: data.payment_id as string, p_document: data.document_id as string }); rpcError(r.error); return { ok: true }; });
export const unreconcileKenyaBankLine = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ line_id: z.string().uuid() }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_unreconcile_statement_line", { p_line: data.line_id }); rpcError(r.error); return { ok: true }; });
export const runKenyaSelfTest = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth]).inputValidator(z.object({ company_id: z.string().uuid() }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_run_selftest_v2", { p_company: data.company_id }); rpcError(r.error); return r.data as { passed: boolean; message: string }; });
export const postKenyaManualJournal = createServerFn({ method: "POST" }).middleware([requireSupabaseAuth])
  .inputValidator(z.object({ company_id: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), description: z.string().trim().min(1).max(300), lines: z.array(z.object({ account_id: z.string().uuid(), debit: z.number().min(0), credit: z.number().min(0) })).min(2).max(50) }))
  .handler(async ({ data, context }) => { const r = await context.supabase.rpc("erp_post_manual_journal", { p_company: data.company_id, p_date: data.date, p_description: data.description, p_lines: data.lines }); rpcError(r.error); return { journal: r.data as string }; });
