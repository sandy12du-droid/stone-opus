import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { KenyaData } from "@/lib/kenya-erp";
import { formatMoney } from "@/lib/location";
import { postKenyaManualJournal } from "@/lib/kenya-erp.functions";

type Line = { account_id: string; debit: string; credit: string };
const blank = (): Line => ({ account_id: "", debit: "", credit: "" });
const num = (s: string) => Math.round((Number(s) || 0) * 100) / 100;

export function ManualJournalForm({ data }: { data: KenyaData }) {
  const qc = useQueryClient();
  const post = useServerFn(postKenyaManualJournal);
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState("");
  const [lines, setLines] = useState<Line[]>([blank(), blank()]);
  const [done, setDone] = useState("");
  const dr = lines.reduce((n, l) => n + num(l.debit), 0), cr = lines.reduce((n, l) => n + num(l.credit), 0);
  const filled = lines.filter(l => l.account_id && (num(l.debit) > 0 || num(l.credit) > 0));
  const lineOk = filled.every(l => (num(l.debit) > 0) !== (num(l.credit) > 0));
  const ready = description.trim() && filled.length >= 2 && lineOk && Math.abs(dr - cr) < 0.005 && dr > 0;
  const m = useMutation({
    mutationFn: () => post({ data: { company_id: data.company.id, date, description, lines: filled.map(l => ({ account_id: l.account_id, debit: num(l.debit), credit: num(l.credit) })) } }),
    onSuccess: () => { setDone(`Posted “${description.trim()}”.`); setDescription(""); setLines([blank(), blank()]); qc.invalidateQueries({ queryKey: ["kenya-erp"] }); },
  });
  const set = (i: number, patch: Partial<Line>) => setLines(ls => ls.map((l, j) => j === i ? { ...l, ...patch } : l));
  if (data.accounts.length === 0) return <p className="mb-6 text-sm text-muted-foreground">Set up the chart of accounts before posting journal entries.</p>;
  return <section className="mb-8 border border-border p-5">
    <h2 className="text-sm font-semibold">New journal entry</h2>
    <p className="mt-1 text-xs text-muted-foreground">Posted entries are permanent and appear immediately in Profit &amp; Loss and the Balance Sheet. Correct mistakes with a reversing entry.</p>
    <div className="mt-4 grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
      <label className="text-xs">Date<Input type="date" value={date} onChange={e => setDate(e.target.value)} className="mt-1" /></label>
      <label className="text-xs">Description<Input value={description} maxLength={300} onChange={e => setDescription(e.target.value)} placeholder="e.g. Owner capital contribution" className="mt-1" /></label>
    </div>
    <div className="mt-4 space-y-2">
      {lines.map((l, i) => <div key={i} className="grid grid-cols-[minmax(0,1fr)_110px_110px_auto] items-center gap-2">
        <select aria-label={`Account line ${i + 1}`} value={l.account_id} onChange={e => set(i, { account_id: e.target.value })} className="h-9 min-w-0 rounded-md border border-input bg-background px-2 text-sm">
          <option value="">Select account…</option>
          {data.accounts.map(a => <option key={a.id} value={a.id}>{a.code} · {a.name}</option>)}
        </select>
        <Input aria-label={`Debit line ${i + 1}`} inputMode="decimal" placeholder="Debit" value={l.debit} onChange={e => set(i, { debit: e.target.value, credit: e.target.value ? "" : l.credit })} />
        <Input aria-label={`Credit line ${i + 1}`} inputMode="decimal" placeholder="Credit" value={l.credit} onChange={e => set(i, { credit: e.target.value, debit: e.target.value ? "" : l.debit })} />
        <Button type="button" variant="ghost" size="icon" aria-label={`Remove line ${i + 1}`} disabled={lines.length <= 2} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></Button>
      </div>)}
    </div>
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <Button type="button" variant="outline" size="sm" disabled={lines.length >= 50} onClick={() => setLines(ls => [...ls, blank()])}><Plus className="mr-1 h-4 w-4" />Add line</Button>
      <div className="flex items-center gap-4 text-sm tabular-nums">
        <span>Debits {formatMoney(dr, "KES")}</span><span>Credits {formatMoney(cr, "KES")}</span>
        <span className={Math.abs(dr - cr) < 0.005 ? "text-primary" : "text-destructive"}>{Math.abs(dr - cr) < 0.005 ? "Balanced" : `Out by ${formatMoney(Math.abs(dr - cr), "KES")}`}</span>
        <Button size="sm" disabled={!ready || m.isPending} onClick={() => { setDone(""); m.mutate(); }}>{m.isPending ? "Posting…" : "Post journal entry"}</Button>
      </div>
    </div>
    {m.error && <p role="alert" className="mt-3 text-sm text-destructive">{m.error.message}</p>}
    {done && <p role="status" className="mt-3 text-sm text-primary">{done}</p>}
  </section>;
}
