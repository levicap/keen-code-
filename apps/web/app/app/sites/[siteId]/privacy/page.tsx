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
    <>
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
      <div className="flex flex-col gap-6">
        <DataMatrix site={s} revenue={revenue} />
        <div className="grid gap-6 md:grid-cols-2">
          <Counting site={s} />
          <Retention site={s} />
        </div>
        <Services site={s} revenue={revenue} ai={aiActive} />
        <PolicyText site={s} revenue={revenue} ai={aiActive} />
        {isAdmin && <YourData site={s} />}
      </div>
    </>
  );
}

function Section({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <Card className={cx("p-6", className)}>
      <h2 className="font-medium">{title}</h2>
      <div className="mt-4 text-sm">{children}</div>
    </Card>
  );
}

function Item({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-2">
      <span
        aria-hidden
        className={cx(
          "mt-0.5 inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white",
          ok ? "bg-accent" : "bg-muted",
        )}
      >
        {ok ? "✓" : "✕"}
      </span>
      <span>{children}</span>
    </li>
  );
}

function DataMatrix({ site, revenue }: { site: Site; revenue: boolean }) {
  return (
    <Section title="What is collected">
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">Collected</h3>
          <ul className="flex flex-col gap-2">
            <Item ok>Page address: the path only; query strings are removed except campaign tags (utm_*, ref)</Item>
            <Item ok>Referring website: the domain only, never the full address</Item>
            <Item ok>How far down each page was scrolled, as one percentage</Item>
            <Item ok>Country and region, looked up from the IP address in memory</Item>
            <Item ok>Device type, browser and operating system family, from the user agent in memory</Item>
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
          <h3 className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">Never collected or stored</h3>
          <ul className="flex flex-col gap-2">
            <Item ok={false}>IP addresses</Item>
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
    <Section title="How visitors are counted">
      {site.identity_mode === "cookieless" ? (
        <p>
          <span className="font-medium">Cookieless.</span> Nothing is stored in the visitor’s browser. A visitor is counted with a
          hash of their IP address and user agent, keyed with a random salt that changes every day and is specific to this site.
          Salts are deleted after two days, so hashes can’t be recomputed or linked across days or websites.
        </p>
      ) : (
        <p>
          <span className="font-medium">First-party storage.</span> A random identifier is kept in this site’s own localStorage (
          <code>keen_vid</code>) for {site.first_party_ttl_days} days, so a purchase can be credited to the visit that first
          brought someone in. It is never shared with other sites. Storing an identifier on a device may require consent in some
          jurisdictions.
        </p>
      )}
      <p className="mt-3 text-muted">
        {site.respect_gpc
          ? "Visitors whose browser sends a Global Privacy Control signal are not counted."
          : "Global Privacy Control signals are not currently honoured (this can be turned on in settings)."}
      </p>
    </Section>
  );
}

function Retention({ site }: { site: Site }) {
  return (
    <Section title="Retention and small groups">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
        <dt className="text-muted">Raw events</dt>
        <dd>{site.raw_retention_days} days</dd>
        <dt className="text-muted">Aggregates, revenue, insights</dt>
        <dd>{site.agg_retention_months} months</dd>
        <dt className="text-muted">Data exports</dt>
        <dd>7 days after creation</dd>
        <dt className="text-muted">Backups</dt>
        <dd>30 days</dd>
      </dl>
      {site.k_threshold > 1 ? (
        <p className="mt-3 text-muted">
          Any group with fewer than {site.k_threshold} visitors (or customers) is hidden or merged in reports, insights and AI
          answers, so small groups can’t be singled out. Data exports contain the underlying pseudonymous records and are
          available to admins only.
        </p>
      ) : (
        <p className="mt-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2">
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
    <Section title="Services involved">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem]">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="pb-2 font-medium">Service</th>
              <th className="pb-2 font-medium">Purpose</th>
              <th className="pb-2 font-medium">Data</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.map((r) => (
              <tr key={r.name}>
                <td className="py-2 pr-4 align-top font-medium whitespace-nowrap">{r.name}</td>
                <td className="py-2 pr-4 align-top whitespace-nowrap text-muted">{r.role}</td>
                <td className="py-2 align-top">{r.data}</td>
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
    <Section title="Text for your privacy policy">
      <p className="text-muted">A plain-language paragraph you can adapt. It is not legal advice.</p>
      <div className="mt-3 rounded-md border border-border bg-surface-2 p-4 whitespace-pre-line">{text}</div>
      <Button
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
    <Section title="Your data">
      <div className="flex flex-col gap-6">
        <div>
          <h3 className="font-medium">Export</h3>
          <p className="mt-1 text-muted">
            Download everything stored for this site: raw events within the retention period, daily aggregates, revenue,
            performance data, insights and settings, as CSV and JSON in a zip file. Exports can be downloaded for 7 days.
          </p>
          <Button className="mt-3" variant="secondary" loading={create.isPending} disabled={busy} onClick={() => create.mutate()}>
            {busy ? "Preparing export…" : "Export data"}
          </Button>
          {create.error && (
            <div className="mt-3">
              <Alert>{create.error.message}</Alert>
            </div>
          )}
          {list.length > 0 && (
            <ul className="mt-4 divide-y divide-border rounded-md border border-border">
              {list.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>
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
                      className="text-sm font-medium text-accent hover:underline"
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
        </div>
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
      </div>
    </Section>
  );
}
