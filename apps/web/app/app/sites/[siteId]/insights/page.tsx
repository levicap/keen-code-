"use client";

import { useParams } from "next/navigation";
import { InsightCard } from "@/components/insights";
import { Alert, Button, Card, PageHeader, Spinner } from "@/components/ui";
import { useInsights, useRefreshInsights } from "@/lib/ai";
import { useOrgs, useSite } from "@/lib/queries";

export default function InsightsPage() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId).data;
  const orgs = useOrgs();
  const insights = useInsights(siteId, 50);
  const refresh = useRefreshInsights(siteId);
  const role = orgs.data?.find((o) => o.id === site?.organization_id)?.role;
  const canRefresh = role === "owner" || role === "admin";

  if (insights.isPending || !site) return <Spinner />;
  if (insights.error) return <Alert>{insights.error.message}</Alert>;

  return (
    <>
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
        <div className="mb-4">
          <Alert kind={refresh.data.created > 0 ? "success" : "info"}>
            {refresh.data.created > 0
              ? `${refresh.data.created} new ${refresh.data.created === 1 ? "insight" : "insights"}.`
              : "Nothing new since the last check."}
          </Alert>
        </div>
      )}
      {refresh.error && (
        <div className="mb-4">
          <Alert>{refresh.error.message}</Alert>
        </div>
      )}
      {insights.data.length === 0 ? (
        <Card className="p-6 text-sm text-muted">
          No insights yet. They appear once there’s at least a full week of data with enough visitors to draw conclusions — for
          example a significant change in revenue or conversion, a source that brings unusually valuable customers, or a day that
          breaks the usual pattern.
        </Card>
      ) : (
        <div className="flex flex-col gap-3">
          {insights.data.map((i) => (
            <InsightCard key={i.id} insight={i} timezone={site.timezone} />
          ))}
        </div>
      )}
    </>
  );
}
