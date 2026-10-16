"use client";

import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type ReactNode } from "react";
import { CreateFunnel, FunnelView, windowLabel } from "@/components/conversions/funnel-view";
import { JourneysView } from "@/components/conversions/journeys-view";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Button, Card, Segmented, Spinner } from "@/components/ui";
import { useOrgs, useSite } from "@/lib/queries";
import { useFunnels, type JourneyParams, type Matcher } from "@/lib/stats";

export default function ConversionsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Conversions />
    </Suspense>
  );
}

type Tab = "funnels" | "journeys";

const TABS = [
  { value: "funnels", label: "Funnel" },
  { value: "journeys", label: "Journeys" },
] as const;

function Conversions() {
  const { siteId } = useParams<{ siteId: string }>();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab: Tab = params.get("tab") === "journeys" ? "journeys" : "funnels";
  const [journey, setJourney] = useState<JourneyParams>({ anchor: null, direction: "after", depth: 3, goal: null, outcome: "all" });

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params.toString());
    if (t === "funnels") next.delete("tab");
    else next.set("tab", t);
    router.replace(`${pathname}?${next.toString()}`, { scroll: false });
  };

  const tabs = <Segmented label="Conversions" value={tab} options={TABS} onChange={setTab} />;

  return (
    <>
      <StatsToolbar />
      {tab === "funnels" ? (
        <Funnels
          siteId={siteId}
          tabs={tabs}
          onExplore={(anchor) => {
            setJourney({ ...journey, anchor, direction: "after" });
            setTab("journeys");
          }}
        />
      ) : (
        <div className="flex flex-col gap-[18px]">
          <div className="flex flex-wrap items-center gap-2.5">{tabs}</div>
          <JourneysView siteId={siteId} params={journey} setParams={setJourney} />
        </div>
      )}
    </>
  );
}

function PlusIcon() {
  return (
    <svg aria-hidden width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

function Funnels({ siteId, tabs, onExplore }: { siteId: string; tabs: ReactNode; onExplore: (m: Matcher) => void }) {
  const funnels = useFunnels(siteId);
  const site = useSite(siteId).data;
  const role = useOrgs().data?.find((o) => o.id === site?.organization_id)?.role;
  const canEdit = role === "owner" || role === "admin";
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  if (funnels.isPending) return <Spinner />;
  if (funnels.error) return <Alert>{funnels.error.message}</Alert>;
  const list = funnels.data;
  const current = list.find((f) => f.id === selected) ?? list[0];

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center gap-2.5">
        {tabs}
        {list.length > 0 && (
          <label className="inline-flex min-w-0 items-center gap-2 text-[13px] text-muted">
            Funnel
            <select
              value={creating ? "" : (current?.id ?? "")}
              onChange={(e) => {
                setSelected(e.target.value);
                setCreating(false);
              }}
              className="h-10 max-w-[16rem] min-w-0 truncate rounded-[10px] border border-border bg-surface px-3 text-sm font-semibold text-text sm:max-w-xs"
            >
              {creating && (
                <option value="" disabled>
                  New funnel…
                </option>
              )}
              {list.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} · {f.steps.length} steps · {windowLabel(f.window_seconds)}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex-1" />
        {canEdit && !creating && (
          <Button className="bg-text! text-bg! hover:opacity-90" onClick={() => setCreating(true)}>
            <PlusIcon />
            New funnel
          </Button>
        )}
      </div>

      {creating ? (
        <CreateFunnel siteId={siteId} onDone={(id) => (setSelected(id), setCreating(false))} onCancel={() => setCreating(false)} />
      ) : current ? (
        <FunnelView
          key={current.id}
          siteId={siteId}
          funnel={current}
          canEdit={canEdit}
          onDeleted={() => setSelected(null)}
          onExplore={onExplore}
        />
      ) : (
        <Card className="flex flex-col items-center px-6 py-12 text-center">
          <span aria-hidden className="mb-4 inline-flex size-12 items-center justify-center rounded-[14px] bg-accent-soft text-accent">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 5h16l-6 7.5V19l-4 2v-8.5L4 5z" />
            </svg>
          </span>
          <p className="text-[16px] font-semibold">Build your first funnel</p>
          <p className="mt-1 max-w-md text-sm text-muted">
            A funnel shows how many visitors move through steps in order (for example Pricing → Sign up → Purchase) and where
            they drop off.
          </p>
          {canEdit && (
            <Button className="mt-5" onClick={() => setCreating(true)}>
              <PlusIcon />
              New funnel
            </Button>
          )}
        </Card>
      )}
    </div>
  );
}
