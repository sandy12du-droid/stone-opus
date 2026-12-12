import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Check, Copy, ExternalLink } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/location";
import { kenyaSearchKindLabel, type KenyaSearchResult } from "@/lib/kenya-search";
import type { KenyaData } from "@/lib/kenya-erp";

export function KenyaRecordDetails({ data, result }: { data: KenyaData; result: KenyaSearchResult }) {
  const [copied, setCopied] = useState(false);
  const money = (n: unknown) => formatMoney(Number(n), "KES");
  const account = new Map(data.accounts.map(a => [a.id, `${a.code} ${a.name}`]));
  const doc = data.documents.find(d => d.id === result.id && d.company_id === data.company.id);
  const stock = result.kind === "stock" ? data.stock.find(s => s.id === result.id && s.company_id === data.company.id) : undefined;
  const payment = result.kind === "refund" ? data.payments.find(p => p.id === result.id && p.company_id === data.company.id) : undefined;
  const paymentDoc = payment ? data.documents.find(d => d.id === payment.document_id && d.company_id === data.company.id) : undefined;
  const journal = result.kind === "ledger" ? data.journals.find(j => j.id === result.id && j.company_id === data.company.id) : undefined;
  const journalIds = result.kind === "ledger" ? [result.id] : data.journals.filter(j =>
    j.company_id === data.company.id && (j.source_document_id === result.id || j.source_stock_movement_id === result.id || j.source_payment_id === result.id)
  ).map(j => j.id);
  const lines = data.lines.filter(l => l.company_id === data.company.id && journalIds.includes(l.journal_id));
  const items = doc ? data.items.filter(i => i.document_id === doc.id && i.company_id === data.company.id) : [];
  const party = doc?.party_id ? data.parties.find(p => p.id === doc.party_id && p.company_id === data.company.id) : undefined;
  const fields: [string, unknown][] = doc ? [["Number", doc.number], ["Status", doc.status], ["Party", party?.name ?? "—"], ["KRA PIN", party?.kra_pin || "—"], ["Date", doc.document_date], ["Due", doc.due_date], ["Subtotal", money(doc.subtotal)], ["VAT", money(doc.tax_amount)], ["Total", money(doc.total)], ["Supplier reference", doc.supplier_reference || "—"], ["Notes", doc.notes || "—"]]
    : stock ? [["Item", stock.item], ["Type", stock.kind], ["Quantity", `${Number(stock.quantity)} ${stock.unit}`], ["Unit cost", money(stock.unit_cost)], ["Value", money(stock.value)], ["From bin", stock.from_bin || "—"], ["To bin", stock.to_bin || "—"], ["Reference", stock.reference || "—"], ["Reason", stock.reason || "—"], ["Date", stock.movement_date]]
    : payment ? [["Reference", payment.reference], ["Credit note", paymentDoc?.number ?? "—"], ["Account", account.get(payment.account_id) ?? "—"], ["Amount", money(payment.amount)], ["Date", payment.payment_date]]
    : journal ? [["Description", journal.description], ["Date", journal.journal_date], ["Total debit", money(lines.reduce((n, l) => n + Number(l.debit), 0))], ["Total credit", money(lines.reduce((n, l) => n + Number(l.credit), 0))]]
    : [["Description", result.label], ["Date", result.date]];
  const copyLink = async () => {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true); window.setTimeout(() => setCopied(false), 2000);
  };
  return <AppShell title={result.label} subtitle={`${kenyaSearchKindLabel[result.kind]} · ${data.company.name}`}>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <Button asChild variant="ghost" size="sm"><Link to="/kenya/$section" params={{ section: "search" }}><ArrowLeft className="mr-2 h-4 w-4" />Back to search</Link></Button>
      <div className="flex gap-2"><Button variant="outline" size="sm" onClick={copyLink}>{copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}{copied ? "Link copied" : "Copy link"}</Button><Button asChild variant="outline" size="sm"><Link to="/kenya/$section" params={{ section: result.section }}><ExternalLink className="mr-2 h-4 w-4" />Open in list</Link></Button></div>
    </div>
    <dl className="grid gap-x-8 gap-y-0 border-y border-border sm:grid-cols-2">{fields.map(([key, value]) => <div key={key} className="flex justify-between gap-4 border-b border-border py-3 text-sm last:border-b-0"><dt className="text-muted-foreground">{key}</dt><dd className="break-words text-right font-medium capitalize">{String(value)}</dd></div>)}</dl>
    {items.length > 0 && <section className="mt-8"><h2 className="mb-3 text-sm font-semibold">Line items</h2><div className="overflow-x-auto border-y border-border"><Table><TableHeader><TableRow><TableHead>Description</TableHead><TableHead>Quantity</TableHead><TableHead className="text-right">Net</TableHead><TableHead className="text-right">VAT</TableHead></TableRow></TableHeader><TableBody>{items.map(item => <TableRow key={item.id}><TableCell>{item.description}</TableCell><TableCell className="tabular-nums">{Number(item.quantity)} {item.unit}</TableCell><TableCell className="text-right tabular-nums">{money(item.net_amount)}</TableCell><TableCell className="text-right tabular-nums">{money(item.tax_amount)}</TableCell></TableRow>)}</TableBody></Table></div></section>}
    {lines.length > 0 && <section className="mt-8"><h2 className="mb-3 text-sm font-semibold">Ledger entries</h2><div className="overflow-x-auto border-y border-border"><Table><TableHeader><TableRow><TableHead>Account</TableHead><TableHead className="text-right">Debit</TableHead><TableHead className="text-right">Credit</TableHead></TableRow></TableHeader><TableBody>{lines.map(line => <TableRow key={line.id}><TableCell>{account.get(line.account_id) ?? "Unknown account"}</TableCell><TableCell className="text-right tabular-nums">{Number(line.debit) ? money(line.debit) : "—"}</TableCell><TableCell className="text-right tabular-nums">{Number(line.credit) ? money(line.credit) : "—"}</TableCell></TableRow>)}</TableBody></Table></div></section>}
    <p className="mt-6 text-xs text-muted-foreground">Only signed-in members of this Kenya company can open this link.</p>
  </AppShell>;
}
