"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ToolbarView } from "@/components/stats-toolbar";
import { Alert, Card, Select, Spinner } from "@/components/ui";
import { BOT_CATEGORIES, useBotTraffic } from "@/lib/bots";
import { PERIODS, fmtInt, useStatsParams } from "@/lib/stats";
import { CrawlerConnectionStatus } from "@/components/settings/crawler-sdk-section";

export default function BotsPage() {
  return <Suspense fallback={<Spinner />}><Bots /></Suspense>;
}

function Bots() {
  const { siteId } = useParams<{ siteId: string }>();
  const { period, setPeriod, primaryRange } = useStatsParams();
  const [category, setCategory] = useState("");
  const [verification, setVerification] = useState("");
  const [page, setPage] = useState("");
  const report = useBotTraffic(siteId, period, category, verification, page, primaryRange);
  const data = report.data;
  const number = (value: number | null) => value === null ? "—" : fmtInt(value);
  const max = Math.max(1, ...(data?.series.map((p) => p.requests ?? 0) ?? []));

  return <>
    <ToolbarView title="Bots & AI crawlers" period={period} periods={PERIODS} onPeriod={setPeriod}
      periodLabel={primaryRange ? `${primaryRange.from} – ${primaryRange.to}` : undefined}
      filters={page ? [{ dim: "page", label: "Page", value: page }] : []} onRemove={() => setPage("")}
      controls={<>
        <label><span className="sr-only">Crawler category</span>
          <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-[38px] w-44">
            <option value="">All categories</option>
            {Object.entries(BOT_CATEGORIES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </Select>
        </label>
        <label><span className="sr-only">Verification</span>
          <Select value={verification} onChange={(e) => setVerification(e.target.value)} className="h-[38px] w-40">
            <option value="">All verification</option><option value="verified">IP verified</option><option value="ua_only">Not IP verified</option>
          </Select>
        </label>
      </>} />
    <p className="mb-5 max-w-4xl text-sm leading-relaxed text-muted">
      Automated page requests, not unique visitors. These never count toward human traffic, conversions or revenue.
      “IP verified” means the claimed crawler matched its provider’s published IP ranges. “UA only” is an unverified user-agent claim;
      data-center traffic is a heuristic, not proof of a bot.
    </p>
    <CrawlerConnectionStatus siteId={siteId} />
    {report.isPending ? <Spinner /> : report.error ? <Alert>{report.error.message}</Alert> : data && <div className="flex flex-col gap-[18px]">
      <div className="grid gap-3.5 sm:grid-cols-3">
        {[["Crawler requests", data.requests], ["AI crawler requests", data.ai_requests], ["IP-verified requests", data.verified_requests]].map(([label, count]) =>
          <Card key={String(label)} className="p-5"><h2 className="text-sm font-medium text-muted">{label}</h2>
            <p className="mt-2 text-3xl font-bold tabular-nums">{number(count as number | null)}</p></Card>)}
      </div>
      {data.suppressed && <Alert kind="info">Not enough requests for this filtered report. Try a wider date range or remove a filter.</Alert>}
      {data.requests === 0 && <Card className="p-6 text-sm leading-relaxed text-muted">
        No crawler requests recorded for this period. Check the connection panel above: the browser script alone cannot
        measure crawlers that don’t run JavaScript. Existing discarded traffic cannot be recovered retroactively.
      </Card>}
      <div className="grid items-start gap-[18px] lg:grid-cols-2">
        <Card className="overflow-hidden p-5">
          <h2 className="mb-3 font-semibold">Crawlers</h2>
          <div className="overflow-x-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-border text-xs text-muted"><th className="pb-3">Crawler / purpose</th><th className="px-3 pb-3">Identity</th><th className="pb-3 text-right">Requests</th></tr></thead>
            <tbody>{data.crawlers.rows.map((r) => <tr key={`${r.crawler}-${r.verified}`} className="border-b border-border/50">
              <td className="py-3 font-medium">{r.crawler}<span className="mt-0.5 block text-xs font-normal text-muted">{BOT_CATEGORIES[r.category] ?? r.category}</span></td>
              <td className="px-3 text-xs whitespace-nowrap text-muted">{r.category === "suspected" ? "Heuristic" : r.verified ? "IP verified" : "UA only"}</td>
              <td className="text-right tabular-nums">{fmtInt(r.requests)}</td></tr>)}
              {data.crawlers.other && <tr><td className="pt-3 text-muted" colSpan={2}>Other · smaller groups</td><td className="pt-3 text-right tabular-nums">{fmtInt(data.crawlers.other.requests)}</td></tr>}
            </tbody></table></div>
          {!data.crawlers.rows.length && !data.crawlers.other && <p className="mt-4 text-sm text-muted">{data.crawlers.suppressed ? "Small groups are hidden." : "No crawler data."}</p>}
        </Card>
        <Card className="overflow-hidden p-5">
          <h2 className="mb-3 font-semibold">Requested pages</h2>
          <div className="max-h-96 overflow-auto"><table className="w-full text-left text-sm">
            <thead><tr className="border-b border-border text-xs text-muted"><th className="pb-3">Page · select to filter</th><th className="pb-3 text-right">Requests</th></tr></thead>
            <tbody>{data.pages.rows.map((r) => <tr key={r.path} className="border-b border-border/50"><td className="max-w-xs py-3 pr-3">
              <button className="block max-w-full truncate font-mono text-xs text-accent hover:underline" title={r.path} onClick={() => setPage(r.path)}>{r.path}</button>
            </td><td className="text-right tabular-nums">{fmtInt(r.requests)}</td></tr>)}
              {data.pages.other && <tr><td className="pt-3 text-muted">Other · smaller groups</td><td className="pt-3 text-right tabular-nums">{fmtInt(data.pages.other.requests)}</td></tr>}
            </tbody></table></div>
          {!data.pages.rows.length && !data.pages.other && <p className="mt-4 text-sm text-muted">{data.pages.suppressed ? "Small groups are hidden." : "No requested pages."}</p>}
        </Card>
      </div>
      <Card className="p-5">
        <h2 className="font-semibold">Daily activity</h2>
        <p className="mt-1 text-xs text-muted">Site timezone. Only days with recorded requests are listed; — means a hidden small group.</p>
        <div className="mt-4 max-h-72 space-y-2 overflow-auto">
          {data.series.map((p) => <div key={p.time} className="grid grid-cols-[6rem_1fr_4rem] items-center gap-3 text-xs tabular-nums">
            <span>{p.time}</span><div className="h-2 overflow-hidden rounded bg-surface-2"><div className="h-full rounded bg-accent" style={{ width: `${((p.requests ?? 0) / max) * 100}%` }} /></div>
            <span className="text-right">{number(p.requests)}</span></div>)}
          {!data.series.length && <p className="text-sm text-muted">No activity yet.</p>}
        </div>
      </Card>
      <p className="text-xs text-muted">Small request groups are merged or hidden using your site’s minimum group size. Counts may not add up where details are hidden. AI categories describe a provider’s stated crawler purpose, not proof of how your content is used.</p>
    </div>}
    <Card className="mt-[18px] p-5 text-sm leading-relaxed">
      <h2 className="font-semibold">Install once, report crawlers automatically</h2>
      <p className="mt-2 text-muted">For Next.js, open <Link href={`/app/sites/${siteId}/settings?tab=installation`} className="text-accent underline">Settings → Installation</Link> and use the guided SDK setup.
        Existing browser tracking stays unchanged. Server credentials stay secret; raw IPs and user agents are classified in memory only.</p>
      <p className="mt-2 text-muted">The server SDK becomes authoritative for crawler counts once its connection reaches the collector cache. Use one server integration per request. Rate limits and delivery failures mean this is not a complete access log.</p>
      <Link href="/docs#bots" className="mt-3 inline-block font-medium text-accent hover:underline">Server-side integration guide →</Link>
    </Card>
  </>;
}
