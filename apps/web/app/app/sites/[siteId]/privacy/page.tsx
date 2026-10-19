"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDelete } from "@/components/confirm-delete";
import { Alert, Button, Card, PageHeader, Spinner, cx } from "@/components/ui";
import { useAIStatus } from "@/lib/ai";
import { api, type Site } from "@/lib/api";
import { exportDownloadURL, fmtBytes, fmtDateTime, useCreateExport, useExports } from "@/lib/lifecycle";
import { useOrgs, useSite } from "@/lib/queries";
import { useRevenueConnected } from "@/lib/stats";

export default function PrivacyCenterPage() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId);
  const orgs = useOrgs();
  const revenueSource = useRevenueConnected(siteId);
  const ai = useAIStatus(siteId);

  if (site.isPending) return <Spinner />;
  if (site.error) return <Alert>{site.error.message}</Alert>;
  const s = site.data;
  const role = orgs.data?.find((o) => o.id === s.organization_id)?.role;
  const isAdmin = role === "owner" || role === "admin";
  const revenue = revenueSource.connected;
  const aiActive = s.ai_enabled && !!ai.data?.configured;

  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader
        title="Privacy Center"
        description={
          <>
            What this site collects, what it never collects, and how long data is kept, generated from the site’s current
            settings.{" "}
            {isAdmin && (
              <Link className="underline" href={`/app/sites/${siteId}/settings`}>
                Change settings
              </Link>
            )}
          </>
        }
      />
      <div className="flex flex-col gap-[18px]">
        <nav aria-label="On this page" className="-mt-4 flex flex-wrap gap-1.5">
          {TOC.filter((t) => isAdmin || (t.id !== "your-data" && t.id !== "delete")).map((t) => (
            <a
              key={t.id}
              href={`#${t.id}`}
              className={cx(
                "inline-flex h-8 items-center rounded-[9px] border border-border bg-surface px-3 text-[13px] font-medium transition-colors hover:bg-surface-2",
                t.id === "delete" ? "text-danger" : "text-text/80 hover:text-text",
              )}
            >
              {t.label}
            </a>
          ))}
        </nav>
        <Counting site={s} />
        <DataMatrix site={s} revenue={revenue} />
        <Retention site={s} />
        <Services site={s} revenue={revenue} ai={aiActive} />
        <PolicyText site={s} revenue={revenue} ai={aiActive} />
        {isAdmin && <YourData site={s} />}
      </div>
    </div>
  );
}

const TOC = [
  { id: "count", label: "How visitors are counted" },
  { id: "collect", label: "What is collected" },
  { id: "retain", label: "Retention" },
  { id: "services", label: "Services" },
  { id: "policy", label: "Policy text" },
  { id: "your-data", label: "Export" },
  { id: "delete", label: "Delete data" },
];

function Section({
  id,
  title,
  description,
  children,
  className,
  danger,
}: {
  id: string;
  title: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  danger?: boolean;
}) {
  return (
    <Card className={cx("p-5 sm:p-6", danger && "border-danger/30", className)}>
      <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-28 flex-col gap-3.5">
        <div>
          <h2 id={`${id}-title`} className={cx("text-[18px] font-bold", danger && "text-danger")}>
            {title}
          </h2>
          {description && <p className="mt-1 text-sm leading-normal text-muted">{description}</p>}
        </div>
        <div className="text-sm leading-normal">{children}</div>
      </section>
    </Card>
  );
}

function Check() {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="mt-[3px] shrink-0 text-good">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

function Cross() {
  return (
    <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" className="mt-[3px] shrink-0 text-danger">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

function Item({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-2.5 py-1.5">
      {ok ? <Check /> : <Cross />}
      <span className="sr-only">{ok ? "Collected:" : "Not collected:"}</span>
      <span>{children}</span>
    </li>
  );
}

function DataMatrix({ site, revenue }: { site: Site; revenue: boolean }) {
  return (
    <Section id="collect" title="What is collected">
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <h3 className="mb-1.5 text-[13px] font-bold text-good">Collected</h3>
          <ul className="flex flex-col">
            <Item ok>Page address: the path only; query strings are removed except campaign tags (utm_*, ref)</Item>
            <Item ok>Referring website: the domain only, never the full address</Item>
            <Item ok>How far down each page was scrolled, as one percentage</Item>
            <Item ok>Country and region, looked up from the IP address in memory</Item>
            <Item ok>Device type, browser and operating system family, from the user agent in memory</Item>
            <Item ok>Separate bot request counts by minute, normalized path, fixed crawler name/category and IP-verification status; no bot visitor or session ID</Item>
            <Item ok>
              Custom events you send, with up to 10 properties; values that look like emails, phone or card numbers are dropped
            </Item>
            {site.vitals_enabled && <Item ok>Page-speed timings (Core Web Vitals: LCP, INP, CLS, FCP, TTFB)</Item>}
            {site.heatmaps_enabled && <Item ok>Where on a page clicks land (position only, never what was clicked or typed)</Item>}
            {revenue && (
              <Item ok>
                Payments from Stripe: amount, currency and product. Customers are identified by a keyed hash, not their Stripe ID,
                name or email
              </Item>
            )}
          </ul>
        </div>
        <div>
          <h3 className="mb-1.5 text-[13px] font-bold text-danger">Never collected or stored</h3>
          <ul className="flex flex-col">
            <Item ok={false}>Stored IP addresses (used only in memory)</Item>
            <Item ok={false}>Full user-agent strings or device fingerprints (canvas, fonts, audio…)</Item>
            <Item ok={false}>
              {site.identity_mode === "cookieless" ? "Cookies or any storage on the visitor’s device" : "Cookies"}
            </Item>
            <Item ok={false}>Identifiers shared across websites</Item>
            <Item ok={false}>Names, email addresses or phone numbers</Item>
            <Item ok={false}>City, GPS or other precise location</Item>
            <Item ok={false}>Keystrokes, mouse movements, form contents or session recordings</Item>
            <Item ok={false}>Full referrer URLs and page query strings</Item>
          </ul>
        </div>
      </div>
    </Section>
  );
}

function Counting({ site }: { site: Site }) {
  return (
    <Section id="count" title="How visitors are counted">
      <div className="rounded-[14px] border-2 border-accent p-4">
        <p className="mb-2 flex flex-wrap items-center gap-2.5 text-[15px] font-bold">
          <span aria-hidden className="inline-flex size-[18px] items-center justify-center rounded-full border-2 border-accent">
            <span className="size-2 rounded-full bg-accent" />
          </span>
          {site.identity_mode === "cookieless" ? "Cookieless" : "First-party storage"}
          <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] font-semibold text-accent">Current setting</span>
        </p>
        {site.identity_mode === "cookieless" ? (
          <p className="text-[13.5px] text-muted">
            Nothing is stored in the visitor’s browser. A visitor is counted with a
            hash of their IP address and user agent, keyed with a random salt that changes every day and is specific to this site.
            Salts are deleted after two days, so hashes can’t be recomputed or linked across days or websites.
          </p>
        ) : (
          <p className="text-[13.5px] text-muted">
            A random identifier is kept in this site’s own localStorage (
            <code>keen_vid</code>) for {site.first_party_ttl_days} days, so a purchase can be credited to the visit that first
            brought someone in. It is never shared with other sites. Storing an identifier on a device may require consent in some
            jurisdictions.
          </p>
        )}
      </div>
      <p className="mt-3 flex gap-2.5">
        {site.respect_gpc ? <Check /> : <Cross />}
        <span>
          {site.respect_gpc
            ? "Visitors whose browser sends a Global Privacy Control signal are not counted."
            : "Global Privacy Control signals are not currently honoured (this can be turned on in settings)."}
        </span>
      </p>
    </Section>
  );
}

function Retention({ site }: { site: Site }) {
  const tiles: [string, string][] = [
    ["Raw events", `${site.raw_retention_days} days`],
    ["Aggregates, bots, revenue, insights", `${site.agg_retention_months} months`],
    ["Backups", "30 days"],
    ["Data exports", "7 days after creation"],
  ];
  return (
    <Section id="retain" title="Retention and small groups">
      <dl className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 md:grid-cols-4">
        {tiles.map(([label, value]) => (
          <div key={label} className="rounded-xl bg-surface-2/60 p-3.5">
            <dt className="text-[12.5px] text-muted">{label}</dt>
            <dd className="mt-1 text-[18px] font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {site.k_threshold > 1 ? (
        <p className="mt-3.5 text-muted">
          Any group with fewer than {site.k_threshold} visitors (customers for revenue, requests for bots) is hidden or merged in reports, insights and AI
          answers, so small groups can’t be singled out. Data exports contain the underlying pseudonymous records and are
          available to admins only.
        </p>
      ) : (
        <p className="mt-3.5 rounded-xl bg-warning-soft px-3.5 py-3">
          <b className="text-warning">Small groups are not hidden on this site.</b>{" "}
          <span className="text-muted">
            The minimum group size is 1, so reports, insights and AI answers can show a single visitor or customer. Raise it to 2 or
            more in Settings → General → Privacy to hide small groups again. Data exports are available to admins only.
          </span>
        </p>
      )}
    </Section>
  );
}

function Services({ site, revenue, ai }: { site: Site; revenue: boolean; ai: boolean }) {
  const rows: { name: string; role: string; data: string }[] = [
    {
      name: "Keen Analytics",
      role: "Hosting and processing",
      data: "Everything listed above, stored in the analytics and application databases.",
    },
    {
      name: "Geolocation database",
      role: "Country and region lookup",
      data: "Runs locally on the collector; no lookup leaves the server.",
    },
  ];
  if (revenue)
    rows.push({ name: "Stripe", role: "Revenue source", data: "Keen Analytics reads payments with a restricted key you created." });
  if (ai) {
    rows.push({
      name: "Anthropic (Claude)",
      role: "AI analyst",
      data: "When a member asks a question: the question and aggregated, threshold-protected statistics. No visitor-level data.",
    });
  }
  return (
    <Section id="services" title="Services involved">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem]">
          <thead>
            <tr className="border-b border-border text-left text-xs tracking-[0.04em] text-muted uppercase">
              <th className="py-2.5 pr-3 font-medium">Service</th>
              <th className="py-2.5 pr-3 font-medium">Purpose</th>
              <th className="py-2.5 font-medium">Data</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-b border-border/60 last:border-0">
                <td className="py-3 pr-3 align-top font-semibold whitespace-nowrap">{r.name}</td>
                <td className="py-3 pr-3 align-top whitespace-nowrap text-muted">{r.role}</td>
                <td className="py-3 align-top">{r.data}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!site.ai_enabled && <p className="mt-3 text-muted">The AI analyst is turned off for this site.</p>}
    </Section>
  );
}

function policyText(site: Site, revenue: boolean, ai: boolean) {
  const parts = [
    `We use Keen Analytics, a privacy-first analytics service, to understand how our website is used and which traffic leads to sales. Keen Analytics does not use cookies${site.identity_mode === "first_party" ? " (it stores one random identifier in your browser's local storage for up to " + site.first_party_ttl_days + " days)" : " or store anything on your device"}, does not collect or store IP addresses, and does not track you across other websites.`,
    `It records the pages you visit, the referring website, campaign tags in links, your country and region, and your device type, browser and operating system.${site.vitals_enabled ? " It also measures how quickly pages load." : ""}${site.heatmaps_enabled ? " It records where on a page you click, without what you click on or type." : ""} Your IP address and browser details are used only momentarily to derive these and are never stored.`,
  ];
  if (revenue) {
    parts.push(
      "When you buy something, Keen Analytics links the purchase amount to the visit that led to it, without storing your name, email address or payment details.",
    );
  }
  parts.push(
    `Detailed visit data is kept for ${site.raw_retention_days} days and aggregated statistics for ${site.agg_retention_months} months.${site.k_threshold > 1 ? ` Reports never show groups of fewer than ${site.k_threshold} visitors.` : ""}`,
  );
  if (ai) {
    parts.push(
      "Aggregated statistics (never data about individual visitors) may be processed by Anthropic to answer our team's questions.",
    );
  }
  if (site.respect_gpc) parts.push("If your browser sends a Global Privacy Control signal, you are not counted.");
  return parts.join("\n\n");
}

function PolicyText({ site, revenue, ai }: { site: Site; revenue: boolean; ai: boolean }) {
  const text = policyText(site, revenue, ai);
  const [copied, setCopied] = useState(false);
  return (
    <Section id="policy" title="Text for your privacy policy" description="A plain-language paragraph you can adapt. It is not legal advice.">
      <div className="rounded-xl bg-surface-2/60 p-4 leading-relaxed whitespace-pre-line">{text}</div>
      <Button
        aria-live="polite"
        variant="secondary"
        className="mt-3"
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
      >
        {copied ? "Copied" : "Copy text"}
      </Button>
    </Section>
  );
}

function YourData({ site }: { site: Site }) {
  const exports = useExports(site.id, true);
  const create = useCreateExport(site.id);
  const qc = useQueryClient();
  const router = useRouter();
  const list = exports.data?.exports ?? [];
  const busy = list.some((e) => e.status === "pending" || e.status === "running");

  return (
    <>
      <Section
        id="your-data"
        title="Export your data"
        description="Download everything stored for this site: raw events within the retention period, daily aggregates, revenue, performance data, insights and settings, as CSV and JSON in a zip file. Exports can be downloaded for 7 days."
      >
        <Button variant="secondary" loading={create.isPending} disabled={busy} onClick={() => create.mutate()}>
          {busy ? "Preparing export…" : "Export data"}
        </Button>
        {create.error && (
          <div className="mt-3">
            <Alert>{create.error.message}</Alert>
          </div>
        )}
        {list.length > 0 && (
          <ul className="mt-4 divide-y divide-border/60 rounded-xl border border-border">
            {list.map((e) => (
              <li key={e.id} className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                <span className="tabular-nums">
                  {fmtDateTime(e.created_at)}
                  <span className="block text-xs text-muted">
                    {e.status === "ready" && e.expires_at
                      ? `${fmtBytes(e.size_bytes)} · available until ${fmtDateTime(e.expires_at)}`
                      : e.status === "failed"
                        ? e.error || "Failed"
                        : e.status === "expired"
                          ? "Expired and deleted"
                          : "Preparing…"}
                  </span>
                </span>
                {e.status === "ready" && (
                  <a
                    className="inline-flex h-9 items-center text-sm font-semibold text-accent hover:underline"
                    href={exportDownloadURL(site.id, e.id)}
                    download
                  >
                    Download
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="delete" title="Danger zone" danger>
        <ConfirmDelete
          title="Delete analytics data"
          description="Permanently deletes everything collected so far: events, aggregates, revenue attribution, performance data, insights, AI conversations and exports. The site, its settings and goals stay, and it keeps collecting from now on."
          name={site.name}
          action="Delete data"
          onConfirm={async (confirm) => {
            await api("POST", `/api/v1/sites/${site.id}/data/delete`, { confirm });
            await qc.invalidateQueries({ queryKey: ["stats", site.id] });
            router.push(`/app/orgs/${site.organization_id}/settings`);
          }}
        />
      </Section>
    </>
  );
}
