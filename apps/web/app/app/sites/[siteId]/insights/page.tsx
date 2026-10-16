"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { InsightCard } from "@/components/insights";
import { Alert, Button, Card, Mascot, PageHeader, Segmented, Spinner } from "@/components/ui";
import { useInsights, useRefreshInsights, type Insight } from "@/lib/ai";
import { useOrgs, useSite } from "@/lib/queries";

type Filter = "all" | Insight["severity"];

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "warning", label: "Needs attention" },
  { value: "info", label: "Worth knowing" },
  { value: "positive", label: "Good news" },
];

export default function InsightsPage() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const orgs = useOrgs();
  const insights = useInsights(siteId, 50);
  const refresh = useRefreshInsights(siteId);
  const [filter, setFilter] = useState<Filter>("all");
  const role = orgs.data?.find((o) => o.id === site?.organization_id)?.role;
  const canRefresh = role === "owner" || role === "admin";

  if (insights.isPending || !site) return <Spinner />;
  if (insights.error) return <Alert>{insights.error.message}</Alert>;

  const all = insights.data;
  const shown = filter === "all" ? all : all.filter((i) => i.severity === filter);
  const count = (f: Filter) => (f === "all" ? all.length : all.filter((i) => i.severity === f).length);

  return (
    <div className="mx-auto flex max-w-[960px] flex-col gap-[18px]">
      <PageHeader
        title="Insights"
        description="Automatic checks run every hour on the last complete week and day. Only changes backed by enough visitors and statistical significance are reported."
        actions={
          canRefresh && (
            <Button variant="secondary" loading={refresh.isPending} onClick={() => refresh.mutate()}>
              Check now
            </Button>
          )
        }
      />
      {refresh.data && (
        <Alert kind={refresh.data.created > 0 ? "success" : "info"}>
          {refresh.data.created > 0
            ? `${refresh.data.created} new ${refresh.data.created === 1 ? "insight" : "insights"}.`
            : "Nothing new since the last check."}
        </Alert>
      )}
      {refresh.error && <Alert>{refresh.error.message}</Alert>}
      {all.length === 0 ? (
        <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center">
          <Mascot className="w-32" />
          <p className="text-[16px] font-semibold">No insights yet</p>
          <p className="max-w-lg text-sm leading-relaxed text-muted">
            They appear once there’s at least a full week of data with enough visitors to draw conclusions, for example a
            significant change in revenue or conversion, a source that brings unusually valuable customers, or a day that breaks
            the usual pattern.
          </p>
        </Card>
      ) : (
        <>
          <Segmented
            label="Filter insights"
            value={filter}
            onChange={setFilter}
            className="self-start"
            options={FILTERS.map((f) => ({
              value: f.value,
              label: (
                <>
                  {f.label} <span className="font-medium text-muted tabular-nums">{count(f.value)}</span>
                </>
              ),
            }))}
          />
          {shown.length === 0 ? (
            <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center text-[14.5px] text-muted">
              <Mascot className="w-28" />
              Nothing here. You’re all caught up.
            </Card>
          ) : (
            <div className="flex flex-col gap-3">
              {shown.map((i) => (
                <InsightCard key={i.id} insight={i} timezone={site.timezone} siteId={siteId} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
