import type { KenyaData } from "@/lib/kenya-erp";
import { searchKenya, kenyaSearchKindLabel, type KenyaSearchKind, type KenyaSearchResult } from "@/lib/kenya-search";

const synonyms: Record<string, string[]> = {
  invoice: ["invoice", "invoices", "sales", "customer", "receivable"],
  expense: ["expense", "expenses", "spend", "spent", "cost", "costs"],
  refund: ["refund", "refunds", "repayment", "returned"],
  stock: ["stock", "inventory", "slab", "slabs", "receipt", "transfer", "adjustment", "movement"],
  ledger: ["ledger", "journal", "journals", "debit", "credit", "accounting"],
  sales_order: ["order", "orders", "sales"],
  credit_note: ["credit", "note", "cancelled", "reversal"],
  bill: ["bill", "bills", "supplier", "payable"],
  purchase_order: ["purchase", "purchases", "po", "supplier"],
};

/** Compact, deterministic retrieval: the model receives summaries plus only Kenya-scoped candidates. */
export function buildKenyaAiContext(data: KenyaData, question: string) {
  const companyId = data.company.id;
  const all = (Object.keys(kenyaSearchKindLabel) as KenyaSearchKind[])
    .flatMap(kind => searchKenya(data, "", { kind, limit: 10000 }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const tokens: string[] = question.toLowerCase().match(/[a-z0-9-]+/g) ?? [];
  const expanded = new Set(tokens);
  for (const words of Object.values(synonyms)) if (words.some(w => tokens.includes(w))) for (const w of words) expanded.add(w);
  const scored = all.map((record, index) => {
    const date = new Date(`${record.date}T00:00:00Z`);
    const haystack = `${record.label} ${record.sub} ${record.kind.replaceAll("_", " ")} ${record.date} ${date.toLocaleString("en", { month: "long", timeZone: "UTC" })} ${date.getUTCFullYear()}`.toLowerCase();
    let score = 0;
    for (const token of expanded) if (token.length > 1 && haystack.includes(token)) score += token.length > 4 ? 3 : 2;
    if (question.toLowerCase().includes(record.label.toLowerCase())) score += 20;
    return { record, score, index };
  }).sort((a, b) => b.score - a.score || a.index - b.index);
  const matched = scored.filter(x => x.score > 0).slice(0, 40).map(x => x.record);
  const candidates = [...new Map([...matched, ...all.slice(0, 8)].map(r => [`${r.kind}:${r.id}`, r])).values()];

  const monthly = new Map<string, { count: number; total: number }>();
  for (const d of data.documents.filter(d => d.company_id === companyId)) {
    const key = `${d.kind}|${d.status}|${d.document_date.slice(0, 7)}`;
    const row = monthly.get(key) ?? { count: 0, total: 0 };
    row.count += 1; row.total += Number(d.total); monthly.set(key, row);
  }
  const stockMonthly = new Map<string, { count: number; value: number }>();
  for (const m of data.stock.filter(m => m.company_id === companyId)) {
    const key = `${m.kind}|${m.movement_date.slice(0, 7)}`;
    const row = stockMonthly.get(key) ?? { count: 0, value: 0 };
    row.count += 1; row.value += Number(m.value); stockMonthly.set(key, row);
  }
  const summary = {
    company: data.company.name,
    currency: "KES",
    document_monthly_totals: [...monthly].map(([key, value]) => ({ key, ...value })),
    stock_monthly_values: [...stockMonthly].map(([key, value]) => ({ key, ...value })),
    journal_count: data.journals.filter(j => j.company_id === companyId).length,
  };
  const records = candidates.map(r => ({ id: r.id, kind: r.kind, number_or_description: r.label, details: r.sub, date: r.date, amount_kes: r.amount }));
  return { candidates, prompt: JSON.stringify({ summary, records }) };
}

export function validKenyaCitations(candidates: KenyaSearchResult[], citations: { id: string; kind: string }[]) {
  const allowed = new Map(candidates.map(r => [`${r.kind}:${r.id}`, r]));
  return citations.map(c => allowed.get(`${c.kind}:${c.id}`)).filter((r): r is KenyaSearchResult => Boolean(r)).slice(0, 12);
}
