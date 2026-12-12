import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, FileUp, Landmark, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/location";
import { importKenyaBankStatement, reconcileKenyaBankLine, unreconcileKenyaBankLine } from "@/lib/kenya-erp.functions";
import { kenyaStatementSummary, parseKenyaBankCsv, type KenyaStatementInputLine } from "@/lib/kenya-reconciliation";
import type { KenyaData } from "@/lib/kenya-erp";

const ksh = (value: number) => formatMoney(value, "KES");
const today = () => new Date().toISOString().slice(0, 10);
const selectCls = "h-9 w-full rounded-md border border-input bg-background px-3 text-sm";
const canWrite = (role: string) => ["owner", "accountant", "manager"].includes(role);

type Candidate = {
  key: string;
  paymentId: string | null;
  documentId: string | null;
  recordId: string;
  kind: string;
  amount: number;
  label: string;
  date: string;
};

function bookCandidates(data: KenyaData, accountId: string): Candidate[] {
  const payments = data.payments.flatMap((payment): Candidate[] => {
    if (payment.account_id !== accountId) return [];
    const doc = data.documents.find(d => d.id === payment.document_id);
    if (!doc || !["invoice", "bill", "refund"].includes(doc.kind)) return [];
    const amount = doc.kind === "invoice" ? Number(payment.amount) : -Number(payment.amount);
    const party = data.parties.find(p => p.id === doc.party_id)?.name;
    return [{ key: `payment:${payment.id}`, paymentId: payment.id, documentId: null, recordId: doc.id, kind: doc.kind, amount, date: payment.payment_date, label: `${doc.number} · ${party || doc.kind} · ${payment.reference}` }];
  });
  const expenses = data.documents.flatMap((doc): Candidate[] => {
    if (doc.kind !== "expense" || doc.status !== "posted") return [];
    const journal = data.journals.find(j => j.source_document_id === doc.id);
    if (!journal || !data.lines.some(line => line.journal_id === journal.id && line.account_id === accountId && Number(line.credit) === Number(doc.total))) return [];
    const party = data.parties.find(p => p.id === doc.party_id)?.name;
    return [{ key: `expense:${doc.id}`, paymentId: null, documentId: doc.id, recordId: doc.id, kind: "expense", amount: -Number(doc.total), date: doc.document_date, label: `${doc.number} · ${party || doc.supplier_reference || "Expense"}` }];
  });
  return [...payments, ...expenses].sort((a, b) => b.date.localeCompare(a.date));
}

export function KenyaReconciliation({ data }: { data: KenyaData }) {
  const [selectedId, setSelectedId] = useState(data.bankStatements[0]?.id ?? "");
  const [importing, setImporting] = useState(false);
  const [choices, setChoices] = useState<Record<string, string>>({});
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["kenya-erp"] });
  const statement = data.bankStatements.find(s => s.id === selectedId) ?? data.bankStatements[0];
  const lines = data.bankLines.filter(line => line.statement_id === statement?.id);
  const candidates = useMemo(() => bookCandidates(data, statement?.account_id ?? ""), [data, statement?.account_id]);
  const summary = kenyaStatementSummary(Number(statement?.opening_balance ?? 0), Number(statement?.closing_balance ?? 0), lines);
  const reconcileFn = useServerFn(reconcileKenyaBankLine);
  const unreconcileFn = useServerFn(unreconcileKenyaBankLine);
  const reconcile = useMutation({
    mutationFn: (lineId: string) => {
      const candidate = candidates.find(c => c.key === choices[lineId]);
      if (!candidate) throw new Error("Choose an exact book transaction first.");
      return reconcileFn({ data: { line_id: lineId, payment_id: candidate.paymentId, document_id: candidate.documentId } });
    },
    onSuccess: refresh,
  });
  const unreconcile = useMutation({ mutationFn: (lineId: string) => unreconcileFn({ data: { line_id: lineId } }), onSuccess: refresh });
  const matchedCandidate = (line: KenyaData["bankLines"][number]) => candidates.find(c => c.paymentId === line.matched_payment_id || (c.documentId && c.documentId === line.matched_document_id));
  return <>
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-sm font-semibold">Bank reconciliation · KSh</h2>
        <p className="mt-1 text-xs text-muted-foreground">Match statement movements to Kenya invoice payments, supplier payments, refunds and expenses. Amount, direction and account must agree.</p>
      </div>
      {canWrite(data.role) && <Button size="sm" onClick={() => setImporting(true)}><FileUp className="mr-2 h-4 w-4" />Import statement</Button>}
    </div>
    {data.bankStatements.length === 0 ? <div className="border-y border-border py-12 text-center"><Landmark className="mx-auto mb-3 h-7 w-7 text-primary" /><p className="text-sm font-medium">No bank statements imported</p><p className="mx-auto mt-2 max-w-lg text-sm text-muted-foreground">Import a CSV with Date, Description and Amount columns. Reference and Balance columns are optional. Receipts are positive; payments are negative.</p></div> : <>
      <div className="mb-5 flex flex-wrap items-end gap-3">
        <label className="min-w-64 flex-1 text-xs text-muted-foreground">Statement<select aria-label="Bank statement" className={`${selectCls} mt-1`} value={statement?.id} onChange={e => setSelectedId(e.target.value)}>{data.bankStatements.map(s => <option key={s.id} value={s.id}>{s.name} · {data.accounts.find(a => a.id === s.account_id)?.name}</option>)}</select></label>
        <p className="text-xs text-muted-foreground">{statement?.period_start} to {statement?.period_end}</p>
      </div>
      {statement && <section className="mb-7 grid grid-cols-2 gap-x-6 gap-y-5 border-y border-border py-5 sm:grid-cols-3 xl:grid-cols-6">{[
        ["Opening", Number(statement.opening_balance)], ["Money in", summary.inflow], ["Money out", summary.outflow], ["Closing", Number(statement.closing_balance)], ["Reconciled net", summary.reconciled], ["Balance difference", summary.difference],
      ].map(([label, value]) => <div key={String(label)}><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 text-lg font-semibold tabular-nums">{ksh(Number(value))}</p></div>)}</section>}
      <div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-semibold">Statement entries</h3><p className="text-xs text-muted-foreground">{summary.unmatched} unmatched</p></div>
      {(reconcile.error || unreconcile.error) && <p role="alert" className="mb-3 text-sm text-destructive">{(reconcile.error || unreconcile.error)?.message}</p>}
      <div className="overflow-x-auto border-y border-border"><Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Description / reference</TableHead><TableHead className="text-right">Amount</TableHead><TableHead>Match</TableHead><TableHead /></TableRow></TableHeader><TableBody>{lines.map(line => {
        const matched = matchedCandidate(line);
        const exact = candidates.filter(c => c.amount === Number(line.amount) && !data.bankLines.some(other => other.id !== line.id && (other.matched_payment_id === c.paymentId || (c.documentId && other.matched_document_id === c.documentId))));
        return <TableRow key={line.id}><TableCell className="tabular-nums">{line.transaction_date}</TableCell><TableCell><p>{line.description}</p><p className="mt-1 text-xs text-muted-foreground">{line.reference || "No reference"}</p></TableCell><TableCell className="text-right font-medium tabular-nums">{ksh(Number(line.amount))}</TableCell><TableCell className="min-w-72">{line.status === "reconciled" ? <div className="text-sm"><p className="flex items-center gap-1.5 font-medium text-success"><Check className="h-3.5 w-3.5" />Reconciled</p><p className="mt-1 text-xs text-muted-foreground">{matched?.label ?? line.matched_document_id ?? line.matched_payment_id}</p>{matched && ["invoice", "expense", "refund"].includes(matched.kind) && <Link to="/kenya/record/$kind/$recordId" params={{ kind: matched.kind as "invoice", recordId: matched.recordId }} className="mt-1 inline-block text-xs text-primary hover:underline">Open record</Link>}</div> : <select aria-label={`Match ${line.description}`} className={selectCls} value={choices[line.id] ?? ""} onChange={e => setChoices({ ...choices, [line.id]: e.target.value })} disabled={!canWrite(data.role)}><option value="">Choose exact book match…</option>{exact.map(c => <option key={c.key} value={c.key}>{c.label} · {ksh(c.amount)}</option>)}</select>}</TableCell><TableCell className="text-right">{line.status === "reconciled" ? canWrite(data.role) && <Button size="sm" variant="ghost" onClick={() => unreconcile.mutate(line.id)} disabled={unreconcile.isPending}><RotateCcw className="mr-1 h-3.5 w-3.5" />Undo</Button> : <Button size="sm" variant="outline" onClick={() => reconcile.mutate(line.id)} disabled={!choices[line.id] || reconcile.isPending}>Reconcile</Button>}</TableCell></TableRow>;
      })}</TableBody></Table></div>
      <section className="mt-8"><h3 className="mb-2 text-sm font-semibold">Book transactions for {data.accounts.find(a => a.id === statement?.account_id)?.name}</h3><p className="mb-3 text-xs text-muted-foreground">Invoices appear through their payments because issuing an invoice does not move bank cash.</p><div className="overflow-x-auto border-y border-border"><Table><TableHeader><TableRow><TableHead>Date</TableHead><TableHead>Record</TableHead><TableHead className="text-right">Cash effect</TableHead><TableHead>Status</TableHead></TableRow></TableHeader><TableBody>{candidates.map(c => { const done = data.bankLines.some(line => line.matched_payment_id === c.paymentId || (c.documentId && line.matched_document_id === c.documentId)); return <TableRow key={c.key}><TableCell>{c.date}</TableCell><TableCell>{c.label}</TableCell><TableCell className="text-right tabular-nums">{ksh(c.amount)}</TableCell><TableCell>{done ? "Reconciled" : "Available to match"}</TableCell></TableRow>; })}</TableBody></Table>{candidates.length === 0 && <p className="py-6 text-sm text-muted-foreground">No eligible posted book transactions for this account.</p>}</div></section>
    </>}
    {importing && <ImportStatement data={data} close={() => setImporting(false)} onImported={id => { setSelectedId(id); setImporting(false); refresh(); }} />}
  </>;
}

function ImportStatement({ data, close, onImported }: { data: KenyaData; close: () => void; onImported: (id: string) => void }) {
  const accounts = data.accounts.filter(a => ["1000", "1010", "1020"].includes(a.code));
  const [form, setForm] = useState({ account: accounts.find(a => a.code === "1010")?.id ?? accounts[0]?.id ?? "", name: "", start: today(), end: today(), opening: "0", closing: "0" });
  const [lines, setLines] = useState<KenyaStatementInputLine[]>([]);
  const [parseError, setParseError] = useState("");
  const importFn = useServerFn(importKenyaBankStatement);
  const save = useMutation({ mutationFn: () => importFn({ data: { company_id: data.company.id, account_id: form.account, name: form.name, start: form.start, end: form.end, opening: Number(form.opening), closing: Number(form.closing), lines } }), onSuccess: result => onImported(result.id) });
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = parseKenyaBankCsv(await file.text());
      setLines(parsed); setParseError("");
      const dates = parsed.map(line => line.date).sort();
      const opening = Number(form.opening) || 0;
      const closing = kenyaStatementSummary(opening, 0, parsed).calculatedClosing;
      setForm(current => ({ ...current, name: current.name || file.name.replace(/\.csv$/i, ""), start: dates[0] ?? current.start, end: dates.at(-1) ?? current.end, closing: String(closing) }));
    } catch (error) { setLines([]); setParseError(error instanceof Error ? error.message : "Could not read this CSV."); }
  };
  const calculated = kenyaStatementSummary(Number(form.opening) || 0, Number(form.closing) || 0, lines);
  return <Dialog open onOpenChange={open => !open && close()}><DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto"><DialogHeader><DialogTitle>Import Kenya bank statement</DialogTitle><DialogDescription>CSV columns: Date (YYYY-MM-DD), Description, Amount. Reference is optional. Use positive amounts for receipts and negative amounts for payments.</DialogDescription></DialogHeader><form id="statement-import" className="space-y-4" onSubmit={e => { e.preventDefault(); save.mutate(); }}>
    <div className="grid gap-3 sm:grid-cols-2"><div><Label className="text-xs">Statement name</Label><Input required maxLength={120} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div><div><Label className="text-xs">Book account</Label><select aria-label="Statement account" className={selectCls} value={form.account} onChange={e => setForm({ ...form, account: e.target.value })}>{accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></div><div><Label className="text-xs">Period starts</Label><Input type="date" required value={form.start} onChange={e => setForm({ ...form, start: e.target.value })} /></div><div><Label className="text-xs">Period ends</Label><Input type="date" required value={form.end} onChange={e => setForm({ ...form, end: e.target.value })} /></div><div><Label className="text-xs">Opening balance (KSh)</Label><Input type="number" step="0.01" required value={form.opening} onChange={e => setForm({ ...form, opening: e.target.value })} /></div><div><Label className="text-xs">Closing balance (KSh)</Label><Input type="number" step="0.01" required value={form.closing} onChange={e => setForm({ ...form, closing: e.target.value })} /></div></div>
    <div><Label className="text-xs">Statement CSV</Label><Input aria-label="Statement CSV" type="file" accept=".csv,text/csv" required onChange={e => void readFile(e.target.files?.[0])} /></div>
    {lines.length > 0 && <p className="text-sm text-muted-foreground">{lines.length} entries · calculated closing {ksh(calculated.calculatedClosing)} · difference {ksh(calculated.difference)}</p>}
    {(parseError || save.error) && <p role="alert" className="text-sm text-destructive">{parseError || save.error?.message}</p>}
  </form><DialogFooter><Button variant="ghost" onClick={close}>Cancel</Button><Button type="submit" form="statement-import" disabled={!lines.length || calculated.difference !== 0 || save.isPending}>{save.isPending ? "Importing…" : "Import statement"}</Button></DialogFooter></DialogContent></Dialog>;
}
