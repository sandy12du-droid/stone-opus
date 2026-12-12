import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Bot, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { askKenyaRecords } from "@/lib/kenya-assistant.functions";
import { kenyaSearchKindLabel } from "@/lib/kenya-search";
import type { KenyaData } from "@/lib/kenya-erp";

const examples = ["Show my recent invoices", "What were my expenses this month?", "Find recent stock receipts"];

export function KenyaAssistant({ data }: { data: KenyaData }) {
  const [question, setQuestion] = useState("");
  const ask = useServerFn(askKenyaRecords);
  const mutation = useMutation({ mutationFn: (text: string) => ask({ data: { company_id: data.company.id, question: text } }) });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (question.trim().length >= 3 && !mutation.isPending) mutation.mutate(question.trim());
  };
  return <div className="mx-auto max-w-4xl">
    <section className="border-y border-border py-6">
      <div className="mb-5 flex items-start gap-3"><div className="mt-1 text-primary"><Sparkles className="h-5 w-5" /></div><div><h2 className="font-semibold">Ask your Kenya records</h2><p className="mt-1 text-sm text-muted-foreground">Get answers from invoices, expenses, refunds, stock movements and ledger entries. Answers include links to the source records.</p></div></div>
      <form onSubmit={submit}>
        <label htmlFor="kenya-ai-question" className="sr-only">Question about Kenya records</label>
        <Textarea id="kenya-ai-question" value={question} onChange={e => setQuestion(e.target.value)} placeholder="For example: Which invoices are still unpaid?" className="min-h-28 resize-y" maxLength={1000} disabled={mutation.isPending} />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">Read-only · Kenya only · KSh</p><Button type="submit" disabled={question.trim().length < 3 || mutation.isPending}><Bot className="mr-2 h-4 w-4" />{mutation.isPending ? "Reading records…" : "Ask AI"}</Button></div>
      </form>
      <div className="mt-4 flex flex-wrap gap-2">{examples.map(example => <Button key={example} type="button" size="sm" variant="ghost" className="h-auto border border-border px-3 py-1.5 text-xs" onClick={() => setQuestion(example)} disabled={mutation.isPending}>{example}</Button>)}</div>
    </section>
    {mutation.error && <p role="alert" className="mt-5 border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{mutation.error.message}</p>}
    {mutation.data && <section className="mt-6" aria-live="polite">
      <p className="whitespace-pre-wrap text-sm leading-7">{mutation.data.answer}</p>
      {mutation.data.sources.length > 0 && <div className="mt-6 border-t border-border pt-5"><h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Linked records</h3><div className="divide-y divide-border border-y border-border">{mutation.data.sources.map(record => <Link key={`${record.kind}:${record.id}`} to="/kenya/record/$kind/$recordId" params={{ kind: record.kind, recordId: record.id }} className="group flex items-center justify-between gap-4 py-3 text-sm"><span><span className="font-medium group-hover:underline">{record.label}</span><span className="mt-1 block text-xs text-muted-foreground">{kenyaSearchKindLabel[record.kind]} · {record.sub}</span></span><ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground" /></Link>)}</div></div>}
      <p className="mt-5 text-xs text-muted-foreground">AI can make mistakes. Check the linked records before making financial decisions.</p>
    </section>}
    {!mutation.data && !mutation.error && <div className="py-10 text-center text-sm text-muted-foreground">Your answer and its supporting records will appear here.</div>}
  </div>;
}
