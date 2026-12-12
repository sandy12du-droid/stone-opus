import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Bookmark, Download, Search, ShieldCheck, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { formatMoney } from "@/lib/location";
import { searchKenya, kenyaSearchKindLabel, type KenyaSearchKind } from "@/lib/kenya-search";
import { runKenyaSelfTest } from "@/lib/kenya-erp.functions";
import { deleteKenyaSavedView, listKenyaSavedViews, saveKenyaSavedView } from "@/lib/kenya-views.functions";
import { downloadCsv } from "./KenyaFinance";
import type { KenyaData } from "@/lib/kenya-erp";

const selectClass = "h-9 rounded-md border border-input bg-background px-3 text-sm";

export function KenyaSearch({ data }: { data: KenyaData }) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"" | KenyaSearchKind>("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [saveOpen, setSaveOpen] = useState(false);
  const [viewName, setViewName] = useState("");
  const qc = useQueryClient();
  const viewsQuery = useQuery({ queryKey: ["kenya-saved-views", data.company.id], queryFn: () => listKenyaSavedViews({ data: { company_id: data.company.id } }) });
  const views = viewsQuery.data ?? [];
  const selected = views.find(v => v.id === selectedId);
  const saveFn = useServerFn(saveKenyaSavedView);
  const deleteFn = useServerFn(deleteKenyaSavedView);
  const refreshViews = () => qc.invalidateQueries({ queryKey: ["kenya-saved-views", data.company.id] });
  const save = useMutation({
    mutationFn: (input: { id?: string; name: string }) => saveFn({ data: { company_id: data.company.id, name: input.name, query: q, record_kind: kind, from_date: from, to_date: to, ...(input.id ? { id: input.id } : {}) } }),
    onSuccess: view => { setSelectedId(view.id); setSaveOpen(false); setViewName(""); refreshViews(); },
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteFn({ data: { id, company_id: data.company.id } }),
    onSuccess: () => { setSelectedId(""); refreshViews(); },
  });
  const filtering = Boolean(q.trim() || kind || from || to);
  const results = useMemo(() => filtering ? searchKenya(data, q, { kind: kind || undefined, from: from || undefined, to: to || undefined, limit: 500 }) : [], [data, q, kind, from, to, filtering]);
  const openView = (id: string) => {
    setSelectedId(id);
    const view = views.find(v => v.id === id);
    if (!view) return;
    setQ(view.query); setKind(view.record_kind as "" | KenyaSearchKind); setFrom(view.from_date ?? ""); setTo(view.to_date ?? "");
  };
  const exportCsv = () => downloadCsv(`kenya-search-${new Date().toISOString().slice(0, 10)}.csv`,
    ["Company", "Query", "Type filter", "From", "To", "Record", "Type", "Details", "Date", "Amount KES", "Record ID"],
    results.map(r => [data.company.name, q.trim(), kind ? kenyaSearchKindLabel[kind] : "All", from, to, r.label, kenyaSearchKindLabel[r.kind], r.sub, r.date, r.amount, r.id]));
  return <>
    <section className="mb-5 border-y border-border py-4">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-52 flex-1 text-xs text-muted-foreground">Saved views<select aria-label="Saved views" className={`${selectClass} mt-1 block w-full`} value={selectedId} onChange={e => openView(e.target.value)} disabled={viewsQuery.isLoading}><option value="">Choose a named view…</option>{views.map(view => <option key={view.id} value={view.id}>{view.name}</option>)}</select></label>
        <Button size="sm" variant="outline" onClick={() => { setViewName(selected?.name ?? ""); setSaveOpen(true); }}><Bookmark className="mr-2 h-4 w-4" />{selected ? "Save as new" : "Save view"}</Button>
        {selected && <><Button size="sm" variant="outline" onClick={() => save.mutate({ id: selected.id, name: selected.name })} disabled={save.isPending}>Update view</Button><Button size="sm" variant="ghost" aria-label={`Delete ${selected.name}`} onClick={() => remove.mutate(selected.id)} disabled={remove.isPending}><Trash2 className="h-4 w-4" /></Button></>}
      </div>
      {(viewsQuery.error || save.error || remove.error) && <p role="alert" className="mt-2 text-xs text-destructive">{(viewsQuery.error || save.error || remove.error)?.message}</p>}
      {selected && <p className="mt-2 text-xs text-muted-foreground">“{selected.name}” is open. Change the filters below, then choose Update view to save your changes.</p>}
    </section>
    <div className="mb-5 flex flex-wrap items-end gap-3">
      <div className="relative w-full sm:w-80"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" /><Input autoFocus aria-label="Search Kenya records" placeholder="Number, customer, item, reference…" value={q} onChange={e => setQ(e.target.value)} className="pl-9" /></div>
      <label className="text-xs text-muted-foreground">Type<select aria-label="Record type" className={`${selectClass} mt-1 block`} value={kind} onChange={e => setKind(e.target.value as KenyaSearchKind | "")}><option value="">All records</option>{(Object.keys(kenyaSearchKindLabel) as KenyaSearchKind[]).map(k => <option key={k} value={k}>{kenyaSearchKindLabel[k]}</option>)}</select></label>
      <label className="text-xs text-muted-foreground">From<Input type="date" aria-label="From date" value={from} onChange={e => setFrom(e.target.value)} className="mt-1" /></label>
      <label className="text-xs text-muted-foreground">To<Input type="date" aria-label="To date" value={to} onChange={e => setTo(e.target.value)} className="mt-1" /></label>
      {filtering && <Button size="sm" variant="ghost" onClick={() => { setQ(""); setKind(""); setFrom(""); setTo(""); }}>Clear</Button>}
      <Button size="sm" variant="outline" className="ml-auto" disabled={results.length === 0} onClick={exportCsv}><Download className="mr-2 h-4 w-4" />Export CSV ({results.length})</Button>
    </div>
    {!filtering ? <p className="border-y border-border py-8 text-sm text-muted-foreground">Search or filter to see {data.company.name} records. Results never include other locations.</p>
      : results.length === 0 ? <p className="border-y border-border py-8 text-sm text-muted-foreground">No Kenya records match these filters.</p>
      : <div className="overflow-x-auto border-y border-border"><Table><TableHeader><TableRow><TableHead>Record</TableHead><TableHead>Type</TableHead><TableHead>Date</TableHead><TableHead className="text-right">Amount</TableHead></TableRow></TableHeader><TableBody>{results.map(r => <TableRow key={`${r.kind}:${r.id}`}><TableCell><Link to="/kenya/record/$kind/$recordId" params={{ kind: r.kind, recordId: r.id }} className="font-medium text-foreground hover:underline">{r.label}</Link><p className="mt-1 text-xs capitalize text-muted-foreground">{r.sub}</p></TableCell><TableCell>{kenyaSearchKindLabel[r.kind]}</TableCell><TableCell className="tabular-nums">{r.date}</TableCell><TableCell className="text-right tabular-nums">{r.amount === null ? "—" : formatMoney(r.amount, "KES")}</TableCell></TableRow>)}</TableBody></Table></div>}
    {["owner", "accountant", "manager"].includes(data.role) && <SelfTest companyId={data.company.id} />}
    <Dialog open={saveOpen} onOpenChange={setSaveOpen}><DialogContent className="sm:max-w-md"><DialogHeader><DialogTitle>Save search as a named view</DialogTitle><DialogDescription>Your current search text, record type and date filters will be saved privately to your account.</DialogDescription></DialogHeader><form onSubmit={e => { e.preventDefault(); if (viewName.trim()) save.mutate({ name: viewName.trim() }); }}><label className="text-xs text-muted-foreground" htmlFor="view-name">View name</label><Input id="view-name" autoFocus required maxLength={80} value={viewName} onChange={e => setViewName(e.target.value)} placeholder="e.g. October unpaid invoices" className="mt-1" /><DialogFooter className="mt-5"><Button type="button" variant="ghost" onClick={() => setSaveOpen(false)}>Cancel</Button><Button type="submit" disabled={!viewName.trim() || save.isPending}>{save.isPending ? "Saving…" : "Save view"}</Button></DialogFooter></form></DialogContent></Dialog>
  </>;
}

function SelfTest({ companyId }: { companyId: string }) {
  const run = useMutation({ mutationFn: () => runKenyaSelfTest({ data: { company_id: companyId } }) });
  return <section className="mt-10 border-t border-border pt-6"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-sm font-semibold">Ledger integrity check</h2><p className="mt-1 text-xs text-muted-foreground">Runs a test invoice, payment, credit note, refund, expense and stock movement, checks the books balance and stay Kenya-only, then discards everything.</p></div><Button size="sm" variant="outline" onClick={() => run.mutate()} disabled={run.isPending}><ShieldCheck className="mr-2 h-4 w-4" />{run.isPending ? "Checking…" : "Run check"}</Button></div>
    {run.data && <p role="status" className={`mt-3 text-sm ${run.data.passed ? "text-primary" : "text-destructive"}`}>{run.data.passed ? "Passed" : "Failed"}: {run.data.message.replace(/^(PASS|FAIL): /, "")}</p>}
    {run.error && <p role="alert" className="mt-3 text-sm text-destructive">{run.error.message}</p>}</section>;
}
