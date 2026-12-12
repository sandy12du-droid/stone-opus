import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { Suspense } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { AppShell } from "@/components/layout/AppShell";
import { KenyaRecordDetails } from "@/components/kenya/KenyaRecordDetails";
import { useLocation } from "@/context/LocationContext";
import { kenyaOptions } from "@/lib/kenya-erp";
import { isKenyaSearchKind, searchKenya } from "@/lib/kenya-search";

export const Route = createFileRoute("/_authenticated/kenya/record/$kind/$recordId")({
  beforeLoad: ({ params }) => { if (!isKenyaSearchKind(params.kind)) throw notFound(); },
  head: () => {
    const title = "Kenya Record Details — Arquane OS";
    const description = "Secure, company-scoped Kenya financial and inventory record details in Kenyan shillings.";
    return { meta: [{ title }, { name: "description", content: description }, { property: "og:title", content: title }, { property: "og:description", content: description }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }, { name: "robots", content: "noindex,nofollow" }] };
  },
  notFoundComponent: () => <AppShell title="Record not found"><p className="text-sm text-muted-foreground">This Kenya record does not exist or is not available here. <Link to="/kenya/$section" params={{ section: "search" }} className="text-primary underline">Back to search</Link></p></AppShell>,
  component: KenyaRecordPage,
});

function KenyaRecordPage() {
  const { kind, recordId } = Route.useParams();
  const { location } = useLocation();
  if (location.warehouseCode !== "WH-NBO") return <AppShell title="Kenya record"><p className="text-sm text-muted-foreground">Select Arquane Surfaces Kenya Limited to open this record.</p></AppShell>;
  return <Suspense fallback={<AppShell title="Kenya record"><p role="status" className="text-sm text-muted-foreground">Loading record…</p></AppShell>}><RecordContent kind={kind} recordId={recordId} warehouseId={location.id} /></Suspense>;
}

function RecordContent({ kind, recordId, warehouseId }: { kind: string; recordId: string; warehouseId: string }) {
  const { data } = useSuspenseQuery(kenyaOptions(warehouseId));
  if (!data) return <AppShell title="Kenya record"><p role="alert" className="text-sm text-muted-foreground">You do not have access to this Kenya company.</p></AppShell>;
  if (!isKenyaSearchKind(kind)) return null;
  const result = searchKenya(data, "", { kind, limit: 10000 }).find(r => r.id === recordId);
  if (!result) throw notFound();
  return <KenyaRecordDetails data={data} result={result} />;
}
