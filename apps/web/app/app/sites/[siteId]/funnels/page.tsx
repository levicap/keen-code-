"use client";

import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { FilterPicker } from "@/components/conversions/filter-picker";
import { CreateFunnel, FunnelView, windowLabel } from "@/components/conversions/funnel-view";
import { JourneysView } from "@/components/conversions/journeys-view";
import { StatsToolbar } from "@/components/stats-toolbar";
import { Alert, Button, Card, Spinner, cx } from "@/components/ui";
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

  return (
    <>
      <StatsToolbar />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Conversions" className="inline-flex rounded-xl bg-surface-2 p-1 text-sm font-semibold">
          {(["funnels", "journeys"] as const).map((t) => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={cx("rounded-lg px-4 py-1.5", tab === t ? "bg-surface text-text shadow-sm" : "text-muted hover:text-text")}
            >
              {t === "funnels" ? "Funnels" : "Journeys"}
            </button>
          ))}
        </div>
        <FilterPicker siteId={siteId} />
      </div>
      {tab === "funnels" ? (
        <Funnels
          siteId={siteId}
          onExplore={(anchor) => {
            setJourney({ ...journey, anchor, direction: "after" });
            setTab("journeys");
          }}
        />
      ) : (
        <JourneysView siteId={siteId} params={journey} setParams={setJourney} />
      )}
    </>
  );
}

function Funnels({ siteId, onExplore }: { siteId: string; onExplore: (m: Matcher) => void }) {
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
    <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
      <aside className="flex flex-col gap-1">
        {list.map((f) => (
          <button
            key={f.id}
            onClick={() => {
              setSelected(f.id);
              setCreating(false);
            }}
            className={cx(
              "rounded-lg px-3 py-2 text-left text-sm",
              f.id === current?.id && !creating ? "bg-accent-soft font-medium" : "text-muted hover:bg-surface-2 hover:text-text",
            )}
          >
            {f.name}
            <span className="block text-xs text-muted">
              {f.steps.length} steps · {windowLabel(f.window_seconds)}
            </span>
          </button>
        ))}
        {canEdit && (
          <Button variant="secondary" className="mt-2" onClick={() => setCreating(true)}>
            New funnel
          </Button>
        )}
      </aside>
      <div className="min-w-0">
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
          <Card className="flex flex-col items-center p-10 text-center">
            <p className="font-medium">Build your first funnel</p>
            <p className="mt-1 max-w-md text-sm text-muted">
              A funnel shows how many visitors move through steps in order — for example Pricing → Sign up → Purchase — and where
              they drop off.
            </p>
            {canEdit && (
              <Button className="mt-4" onClick={() => setCreating(true)}>
                New funnel
              </Button>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
