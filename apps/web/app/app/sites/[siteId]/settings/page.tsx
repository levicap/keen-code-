"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDelete } from "@/components/confirm-delete";
import { APIKeysSection } from "@/components/settings/api-keys-section";
import { MCPSection } from "@/components/settings/mcp-section";
import { ExportSection } from "@/components/settings/export-section";
import { GoalsSection } from "@/components/settings/goals-section";
import { StripeBody } from "@/components/settings/stripe-section";
import { RevenueCatBody } from "@/components/settings/revenuecat-section";
import { SearchConsoleCard } from "@/components/settings/search-console-section";
import { LiveBadgeSection } from "@/components/settings/live-badge-section";
import { InstallSnippet } from "@/components/snippet";
import {
  Alert,
  Button,
  Card,
  Field,
  Input,
  Spinner,
  cx,
} from "@/components/ui";
import { api, type Site } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { keys, useOrgs, useSite } from "@/lib/queries";
import {
  useInstallStatus,
  useRevenueCatStatus,
  useStripeStatus,
} from "@/lib/stats";

const TABS = [
  {
    id: "general",
    label: "General",
    icon: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  },
  {
    id: "installation",
    label: "Installation",
    icon: "M12 4v12m0 0l-4-4m4 4l4-4M4 20h16",
  },
  {
    id: "goals",
    label: "Goals",
    icon: "M12 21a9 9 0 100-18 9 9 0 000 18zm0-4a5 5 0 100-10 5 5 0 000 10zm0-4a1 1 0 100-2 1 1 0 000 2z",
  },
  {
    id: "api",
    label: "API",
    icon: "M15 7a4 4 0 11-3.9 4.9L4 19v2h3v-2h2v-2h2l1.1-1.1A4 4 0 0115 7z",
  },
  { id: "export", label: "Import & Export", icon: "M7 7h13l-3-3M17 17H4l3 3" },
  {
    id: "integrations",
    label: "Integrations",
    icon: "M14 4a2 2 0 114 0v2h2a2 2 0 010 4h-2v4h2a2 2 0 010 4h-2v2H6V6h8V4z",
  },
  {
    id: "team",
    label: "Team",
    icon: "M16 19v-1a4 4 0 00-4-4H8a4 4 0 00-4 4v1M10 10a3 3 0 100-6 3 3 0 000 6zm10 9v-1a4 4 0 00-3-3.9M16 4.1a3 3 0 010 5.8",
  },
] as const;
type TabId = (typeof TABS)[number]["id"];

const TAB_INTRO: Record<TabId, string> = {
  general: "Name, domains, how visitors are counted and how long data is kept.",
  installation: "Add the script to your site to start collecting data.",
  goals: "The conversions shown on your dashboard and in funnels.",
  api: "Send events from your backend with a site API key.",
  export: "Take your data with you.",
  integrations:
    "Connect a payment provider with read-only credentials to see revenue by source.",
  team: "People who can see this site’s analytics.",
};

export default function SiteSettingsPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Settings />
    </Suspense>
  );
}

function Settings() {
  const { siteId } = useParams<{ siteId: string }>();
  const site = useSite(siteId);
  const orgs = useOrgs();
  const params = useSearchParams();
  const tab: TabId =
    TABS.find((t) => t.id === params.get("tab"))?.id ?? "general";

  if (site.isPending) return <Spinner />;
  if (site.error) return <Alert>{site.error.message}</Alert>;
  const role = orgs.data?.find((o) => o.id === site.data.organization_id)?.role;
  const canEdit = role === "owner" || role === "admin";
  const current = TABS.find((t) => t.id === tab)!;

  return (
    <div className="grid grid-cols-1 items-start gap-6 py-4 md:grid-cols-12">
      <aside className="md:sticky md:top-24 md:col-span-3">
        <nav
          aria-label="Site settings"
          className="flex gap-1 overflow-x-auto rounded-xl bg-surface-2/70 p-1 md:flex-col"
        >
          {TABS.map((t) => {
            const active = t.id === tab;
            return (
              <Link
                key={t.id}
                href={`/app/sites/${siteId}/settings${t.id === "general" ? "" : `?tab=${t.id}`}`}
                aria-current={active ? "page" : undefined}
                scroll={false}
                className={cx(
                  "flex shrink-0 items-center gap-2.5 rounded-lg px-3.5 py-2.5 text-sm transition-colors",
                  active
                    ? "bg-surface font-semibold text-text shadow-sm"
                    : "font-medium text-muted hover:bg-surface hover:text-text",
                )}
              >
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={cx(
                    "size-[18px] shrink-0",
                    active ? "text-accent" : "text-muted",
                  )}
                >
                  <path d={t.icon} />
                </svg>
                {t.label}
              </Link>
            );
          })}
        </nav>
        <TrackingStatus siteId={siteId} />
      </aside>

      <section className="flex flex-col gap-6 md:col-span-9">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            {current.label}
          </h1>
          <p className="mt-1 text-sm text-muted">{TAB_INTRO[tab]}</p>
        </div>
        {!canEdit && (
          <Alert kind="info">
            You have view-only access. Ask an admin to change these settings.
          </Alert>
        )}
        {tab === "general" && (
          <>
            <GeneralSection site={site.data} disabled={!canEdit} />
            <DomainsSection site={site.data} disabled={!canEdit} />
            <OwnVisitsSection site={site.data} />
            <PrivacySection site={site.data} disabled={!canEdit} />
            <ShareSection site={site.data} disabled={!canEdit} />
            <LiveBadgeSection site={site.data} disabled={!canEdit} />
            {canEdit && <DangerZone site={site.data} />}
          </>
        )}
        {tab === "installation" && (
          <Card className="rounded-xl p-6 shadow-sm">
            <InstallSnippet site={site.data} />
          </Card>
        )}
        {tab === "goals" && (
          <GoalsSection siteId={site.data.id} disabled={!canEdit} />
        )}
        {tab === "api" && (
          <>
            <APIKeysSection siteId={site.data.id} canManage={canEdit} />
            <MCPSection />
          </>
        )}
        {tab === "export" && (
          <ExportSection siteId={site.data.id} canManage={canEdit} />
        )}
        {tab === "integrations" && (
          <Integrations siteId={site.data.id} disabled={!canEdit} />
        )}
        {tab === "team" && <TeamLink orgId={site.data.organization_id} />}
      </section>
    </div>
  );
}

// TrackingStatus: is the site receiving events, and when was the last one?
function TrackingStatus({ siteId }: { siteId: string }) {
  const st = useInstallStatus(siteId, false).data;
  if (!st) return null;
  const live = st.has_events;
  return (
    <div className="mt-6 hidden flex-col gap-2 rounded-xl bg-surface p-4 shadow-sm md:flex">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">
          Tracking
        </span>
        <span
          className={cx(
            "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold",
            live ? "bg-good/10 text-good" : "bg-warning/10 text-warning",
          )}
        >
          <span
            aria-hidden
            className={cx(
              "size-1.5 rounded-full",
              live
                ? "animate-pulse bg-good motion-reduce:animate-none"
                : "bg-warning",
            )}
          />
          {live ? "Live" : "Waiting"}
        </span>
      </div>
      <p className="text-lg font-bold tracking-tight">
        {st.last_event_at
          ? `Last event ${relativeTime(st.last_event_at)}`
          : "No events yet"}
      </p>
      <p className="text-xs leading-snug text-muted">
        Events are collected without cookies or stored IP addresses.
      </p>
    </div>
  );
}

function relativeTime(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function Integrations({
  siteId,
  disabled,
}: {
  siteId: string;
  disabled: boolean;
}) {
  const stripe = useStripeStatus(siteId).data;
  const revenueCat = useRevenueCatStatus(siteId).data;
  const dialog = useRef<HTMLDialogElement>(null);
  const rcDialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">
            Payments &amp; revenue
          </span>
          <span className="text-xs text-muted">Read-only permissions</span>
        </div>
        <div className="flex flex-col justify-between gap-4 rounded-xl bg-surface p-4 shadow-sm transition-shadow hover:shadow-md sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-[#635BFF] text-lg font-bold text-white shadow-sm">
              S
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">Stripe revenue tracking</h3>
                {stripe?.connected ? (
                  <span className="inline-flex items-center gap-1.5 rounded bg-good/10 px-1.5 py-0.5 text-[11px] font-medium text-good">
                    <span
                      aria-hidden
                      className="size-1.5 rounded-full bg-good"
                    />
                    Connected · {stripe.livemode ? "live" : "test"} mode
                  </span>
                ) : (
                  <span className="rounded bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-muted">
                    Recommended
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-sm text-muted">
                Connect a Stripe restricted key to see revenue, conversion and
                revenue per visitor by source, campaign and page.
              </p>
            </div>
          </div>
          <Button
            className="shrink-0 self-start sm:self-center"
            variant={stripe?.connected ? "secondary" : "primary"}
            onClick={() => dialog.current?.showModal()}
          >
            {stripe?.connected ? "Manage" : "Connect"}
          </Button>
        </div>
        <div className="flex flex-col justify-between gap-4 rounded-xl bg-surface p-4 shadow-sm transition-shadow hover:shadow-md sm:flex-row sm:items-center">
          <div className="flex min-w-0 items-center gap-4">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-[#F25A5A] text-lg font-bold text-white shadow-sm">
              R
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-semibold">RevenueCat in-app purchases</h3>
                {revenueCat?.connected && (
                  <span className="inline-flex items-center gap-1.5 rounded bg-good/10 px-1.5 py-0.5 text-[11px] font-medium text-good">
                    <span
                      aria-hidden
                      className="size-1.5 rounded-full bg-good"
                    />
                    Connected{revenueCat.sandbox ? " · sandbox on" : ""}
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-sm text-muted">
                App Store, Google Play and web subscriptions through RevenueCat,
                attributed to the visits that led to them.
              </p>
            </div>
          </div>
          <Button
            className="shrink-0 self-start sm:self-center"
            variant={revenueCat?.connected ? "secondary" : "primary"}
            onClick={() => rcDialog.current?.showModal()}
          >
            {revenueCat?.connected ? "Manage" : "Connect"}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">Search</span>
          <span className="text-xs text-muted">Read-only permissions</span>
        </div>
        <SearchConsoleCard siteId={siteId} disabled={disabled} />
      </div>

      <div className="flex items-start gap-3 rounded-xl bg-surface-2 p-4">
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 size-5 shrink-0 text-good"
        >
          <path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5l8-3zM9 12l2 2 4-4" />
        </svg>
        <div>
          <p className="font-semibold">Encrypted key storage</p>
          <p className="mt-0.5 text-sm text-muted">
            Keys are encrypted with AES-256-GCM before they are stored. Keen
            Analytics only reads payments and keeps amounts and a hashed
            customer reference, never names, emails or card details.
          </p>
        </div>
      </div>

      <dialog
        ref={dialog}
        aria-label="Stripe connection"
        className="m-auto w-full max-w-lg rounded-xl border-0 bg-surface p-0 text-text shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-sm"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">
              {stripe?.connected ? "Stripe connection" : "Connect Stripe"}
            </h3>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
              className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-text"
            >
              ✕
            </button>
          </div>
          <StripeBody siteId={siteId} disabled={disabled} />
        </div>
      </dialog>

      <dialog
        ref={rcDialog}
        aria-label="RevenueCat connection"
        className="m-auto w-full max-w-lg rounded-xl border-0 bg-surface p-0 text-text shadow-2xl backdrop:bg-black/40 backdrop:backdrop-blur-sm"
        onClick={(e) =>
          e.target === rcDialog.current && rcDialog.current?.close()
        }
      >
        <div className="flex flex-col gap-4 p-6">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">
              {revenueCat?.connected
                ? "RevenueCat connection"
                : "Connect RevenueCat"}
            </h3>
            <button
              type="button"
              aria-label="Close"
              onClick={() => rcDialog.current?.close()}
              className="rounded-lg p-1 text-muted hover:bg-surface-2 hover:text-text"
            >
              ✕
            </button>
          </div>
          <RevenueCatBody siteId={siteId} disabled={disabled} />
        </div>
      </dialog>
    </>
  );
}

function TeamLink({ orgId }: { orgId: string }) {
  return (
    <Card className="flex flex-col items-start gap-3 rounded-xl p-6 shadow-sm">
      <p className="text-sm text-muted">
        Team members can see all of your projects. Invite people and manage
        roles on the Team page.
      </p>
      <Link href={`/app/orgs/${orgId}/members`}>
        <Button variant="secondary">Manage team</Button>
      </Link>
    </Card>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="rounded-xl p-6 shadow-sm">
      <h2 className="font-semibold">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-5">{children}</div>
    </Card>
  );
}

// Own visits: stop counting this browser on the site. The flag lives in the
// site's own storage, so it is set by opening the site with #keen-ignore
// (the tracker reads it); #keen-count undoes it. One link per domain, as
// each domain keeps its own storage.
function OwnVisitsSection({ site }: { site: Site }) {
  return (
    <Section
      title="Your own visits"
      description="Stop counting your own visits from this browser. Do it once on each browser and device you use; it lasts until you undo it or clear the site's data."
    >
      <ul className="flex flex-col gap-3">
        {site.domains.map((d) => (
          <li
            key={d}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-4 py-3"
          >
            <span className="font-mono text-sm">{d}</span>
            <span className="flex items-center gap-4">
              <a
                href={`https://${d}/#keen-ignore`}
                target="_blank"
                rel="noopener"
                className="inline-flex items-center rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-on-accent hover:bg-accent-strong"
              >
                Stop counting my visits
              </a>
              <a
                href={`https://${d}/#keen-count`}
                target="_blank"
                rel="noopener"
                className="text-sm text-muted hover:text-text"
              >
                Undo
              </a>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-muted">
        This opens your site in a new tab; that visit isn&rsquo;t counted, and
        neither is anything after it. Visits from localhost are never counted.
      </p>
    </Section>
  );
}

// Public dashboard: a read-only link to this site's traffic reports.
function ShareSection({ site, disabled }: { site: Site; disabled: boolean }) {
  const qc = useQueryClient();
  const submit = useSubmit();
  const [copied, setCopied] = useState(false);
  const shared = !!site.share_token;
  const url =
    shared && typeof window !== "undefined"
      ? `${window.location.origin}/share/${site.share_token}`
      : "";
  const put = (body: {
    enabled: boolean;
    revenue?: boolean;
    regenerate?: boolean;
  }) =>
    submit.run(async () => {
      const updated = await api<Site>("PUT", `/api/v1/sites/${site.id}/share`, {
        revenue: site.share_revenue,
        ...body,
      });
      qc.setQueryData(keys.site(site.id), updated);
    });

  return (
    <Section
      title="Public dashboard"
      description="Share a read-only view of this site’s traffic with anyone who has the link. No account needed."
    >
      {submit.error && <Alert>{submit.error}</Alert>}
      <label
        className={cx(
          "flex items-start gap-3 text-sm",
          disabled && "opacity-60",
        )}
      >
        <input
          type="checkbox"
          className="mt-1"
          disabled={disabled || submit.pending}
          checked={shared}
          onChange={(e) => put({ enabled: e.target.checked })}
        />
        <span>
          <span className="font-medium">Enable the public dashboard</span>
          <span className="block text-muted">
            Visitors, pages, sources, locations and devices. Goals, funnels, the
            AI analyst and settings are never shared. The public page hides
            small groups the same way you’ve set above, so with hiding off,
            single visitors appear there too.
          </span>
        </span>
      </label>
      {shared && (
        <div className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              readOnly
              value={url}
              aria-label="Public dashboard link"
              onFocus={(e) => e.target.select()}
              className="font-mono text-xs"
            />
            <Button
              variant="secondary"
              onClick={() =>
                navigator.clipboard
                  ?.writeText(url)
                  .then(
                    () => (
                      setCopied(true),
                      setTimeout(() => setCopied(false), 1500)
                    ),
                  )
              }
            >
              {copied ? "Copied" : "Copy link"}
            </Button>
            <a
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center rounded-lg px-3 text-sm font-semibold text-accent hover:bg-accent/10"
            >
              Open
            </a>
          </div>
          <label
            className={cx(
              "flex items-start gap-3 text-sm",
              disabled && "opacity-60",
            )}
          >
            <input
              type="checkbox"
              className="mt-1"
              disabled={disabled || submit.pending}
              checked={site.share_revenue}
              onChange={(e) =>
                put({ enabled: true, revenue: e.target.checked })
              }
            />
            <span>
              <span className="font-medium">Include revenue</span>
              <span className="block text-muted">
                Show revenue, conversion rate and revenue per visitor on the
                public page.
              </span>
            </span>
          </label>
          {!disabled && (
            <p className="text-sm text-muted">
              Shared the link with the wrong person?{" "}
              <button
                type="button"
                className="font-medium text-accent hover:underline"
                onClick={() => put({ enabled: true, regenerate: true })}
              >
                Create a new link
              </button>{" "}
              The current one stops working immediately.
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

// digits keeps only digits and drops leading zeros ("01" becomes "1").
function digits(v: string) {
  return v
    .replace(/\D/g, "")
    .replace(/^0+(?=\d)/, "")
    .slice(0, 4);
}

function useSiteUpdate(siteId: string) {
  const qc = useQueryClient();
  const submit = useSubmit();
  const [saved, setSaved] = useState(false);
  const save = (patch: Partial<Site>) =>
    submit.run(async () => {
      setSaved(false);
      const updated = await api<Site>(
        "PATCH",
        `/api/v1/sites/${siteId}`,
        patch,
      );
      qc.setQueryData(keys.site(siteId), updated);
      await qc.invalidateQueries({
        queryKey: keys.sites(updated.organization_id),
      });
      setSaved(true);
    });
  return { ...submit, save, saved };
}

function GeneralSection({ site, disabled }: { site: Site; disabled: boolean }) {
  const u = useSiteUpdate(site.id);
  const [name, setName] = useState(site.name);
  const [timezone, setTimezone] = useState(site.timezone);
  const [currency, setCurrency] = useState(site.currency);
  return (
    <Section title="General">
      <form
        className="grid gap-4 sm:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          u.save({ name, timezone, currency });
        }}
      >
        <Field label="Name" htmlFor="name" error={u.fields.name}>
          <Input
            id="name"
            disabled={disabled}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field label="Timezone" htmlFor="timezone" error={u.fields.timezone}>
          <Input
            id="timezone"
            disabled={disabled}
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
          />
        </Field>
        <Field label="Currency" htmlFor="currency" error={u.fields.currency}>
          <Input
            id="currency"
            disabled={disabled}
            maxLength={3}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
          />
        </Field>
        <SaveRow u={u} disabled={disabled} />
      </form>
    </Section>
  );
}

function SaveRow({
  u,
  disabled,
}: {
  u: ReturnType<typeof useSiteUpdate>;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center gap-3 sm:col-span-full">
      <Button type="submit" loading={u.pending} disabled={disabled}>
        Save
      </Button>
      {u.saved && <span className="text-sm text-muted">Saved.</span>}
      {u.error && <span className="text-sm text-danger">{u.error}</span>}
    </div>
  );
}

function DomainsSection({ site, disabled }: { site: Site; disabled: boolean }) {
  const qc = useQueryClient();
  const s = useSubmit();
  const [domain, setDomain] = useState("");
  const apply = (updated: Site) => qc.setQueryData(keys.site(site.id), updated);
  return (
    <Section
      title="Domains"
      description="Events are accepted only from these hostnames (and their www. variant). Anything else is dropped."
    >
      {s.error && (
        <div className="mb-3">
          <Alert>{s.error}</Alert>
        </div>
      )}
      <ul className="mb-4 divide-y divide-border rounded-md border border-border">
        {site.domains.map((d) => (
          <li
            key={d}
            className="flex items-center justify-between px-3 py-2 text-sm"
          >
            <span className="font-mono">{d}</span>
            {!disabled && site.domains.length > 1 && (
              <Button
                variant="ghost"
                className="h-7"
                onClick={() =>
                  s.run(async () => {
                    apply(
                      await api<Site>(
                        "DELETE",
                        `/api/v1/sites/${site.id}/domains/${encodeURIComponent(d)}`,
                      ),
                    );
                  })
                }
              >
                Remove
              </Button>
            )}
          </li>
        ))}
      </ul>
      {!disabled && (
        <form
          className="flex items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            s.run(async () => {
              apply(
                await api<Site>("POST", `/api/v1/sites/${site.id}/domains`, {
                  domain,
                }),
              );
              setDomain("");
            });
          }}
        >
          <div className="flex-1">
            <Field
              label="Add domain"
              htmlFor="new-domain"
              error={s.fields.domain}
            >
              <Input
                id="new-domain"
                placeholder="shop.example.com"
                required
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
              />
            </Field>
          </div>
          <Button type="submit" variant="secondary" loading={s.pending}>
            Add
          </Button>
        </form>
      )}
    </Section>
  );
}

function PrivacySection({ site, disabled }: { site: Site; disabled: boolean }) {
  const u = useSiteUpdate(site.id);
  const [mode, setMode] = useState(site.identity_mode);
  const [ttl, setTtl] = useState(site.first_party_ttl_days);
  // Kept as typed text (digits only, no leading zeros) so the fields never
  // show "01"; converted to numbers when saving.
  const [kText, setK] = useState(String(site.k_threshold));
  const [rawText, setRawDays] = useState(String(site.raw_retention_days));
  const [aggText, setAggMonths] = useState(String(site.agg_retention_months));
  const k = Number(kText);
  const [gpc, setGpc] = useState(site.respect_gpc);
  const [vitals, setVitals] = useState(site.vitals_enabled);
  const [heatmaps, setHeatmaps] = useState(site.heatmaps_enabled);
  const [aiOn, setAiOn] = useState(site.ai_enabled);

  return (
    <Section
      title="Privacy"
      description="How visitors are counted, how small groups are protected, and how long data is kept."
    >
      <form
        className="flex flex-col gap-6"
        onSubmit={(e) => {
          e.preventDefault();
          u.save({
            identity_mode: mode,
            first_party_ttl_days: ttl,
            k_threshold: k,
            raw_retention_days: Number(rawText),
            agg_retention_months: Number(aggText),
            respect_gpc: gpc,
            vitals_enabled: vitals,
            heatmaps_enabled: heatmaps,
            ai_enabled: aiOn,
          });
        }}
      >
        <fieldset disabled={disabled} className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">
            Visitor identification
          </legend>
          <ModeOption
            checked={mode === "cookieless"}
            onChange={() => setMode("cookieless")}
            title="Cookieless (recommended)"
            body="Nothing is stored in the visitor's browser. Visitors are counted with a hash that changes every day and is specific to this site, so returning visitors can't be recognized across days. Revenue is attributed to the source of the visit where the purchase started."
          />
          <ModeOption
            checked={mode === "first_party"}
            onChange={() => setMode("first_party")}
            title="First-party storage"
            body="A random ID is kept in this site's own localStorage (never shared with other sites) so a purchase can be credited to the visit that first brought someone in, days earlier. Storing an identifier on a visitor's device may require consent in some jurisdictions, so check the rules that apply to you."
          />
          {mode === "first_party" && (
            <div className="ml-7 w-48">
              <Field
                label="Identifier lifetime (days)"
                htmlFor="ttl"
                error={u.fields.first_party_ttl_days}
              >
                <Input
                  id="ttl"
                  type="number"
                  min={1}
                  max={395}
                  value={ttl}
                  onChange={(e) => setTtl(Number(e.target.value))}
                />
              </Field>
            </div>
          )}
        </fieldset>

        <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-3">
          <Field
            label="Minimum group size"
            htmlFor="k"
            error={u.fields.k_threshold}
            hint="Segments with fewer visitors show “Not enough data”. Default 5; 1 turns hiding off."
          >
            <Input
              id="k"
              inputMode="numeric"
              value={kText}
              onChange={(e) => setK(digits(e.target.value))}
            />
          </Field>
          <Field
            label="Raw event retention (days)"
            htmlFor="raw"
            error={u.fields.raw_retention_days}
            hint="Default 90."
          >
            <Input
              id="raw"
              inputMode="numeric"
              value={rawText}
              onChange={(e) => setRawDays(digits(e.target.value))}
            />
          </Field>
          <Field
            label="Aggregate retention (months)"
            htmlFor="agg"
            error={u.fields.agg_retention_months}
            hint="Default 24."
          >
            <Input
              id="agg"
              inputMode="numeric"
              value={aggText}
              onChange={(e) => setAggMonths(digits(e.target.value))}
            />
          </Field>
        </fieldset>
        {k === 1 && (
          <div
            role="alert"
            className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
          >
            <p className="font-semibold text-warning">
              Small-group hiding is off
            </p>
            <p className="mt-1 text-muted">
              Reports, the Realtime globe and the AI analyst will show groups of
              a single visitor, for example one visitor from a given country on
              a given page. Combined with filters, that can describe an
              identifiable person. Your Privacy center will say that small
              groups are not hidden, so update your own privacy policy
              accordingly. Set 2 or more to turn hiding back on.
            </p>
          </div>
        )}

        <label
          className={cx(
            "flex items-start gap-3 text-sm",
            disabled && "opacity-60",
          )}
        >
          <input
            type="checkbox"
            className="mt-1"
            disabled={disabled}
            checked={gpc}
            onChange={(e) => setGpc(e.target.checked)}
          />
          <span>
            <span className="font-medium">Respect Global Privacy Control</span>
            <span className="block text-muted">
              Don’t count visitors whose browser sends a GPC signal.
            </span>
          </span>
        </label>

        <label
          className={cx(
            "flex items-start gap-3 text-sm",
            disabled && "opacity-60",
          )}
        >
          <input
            type="checkbox"
            className="mt-1"
            disabled={disabled}
            checked={vitals}
            onChange={(e) => setVitals(e.target.checked)}
          />
          <span>
            <span className="font-medium">Collect Core Web Vitals</span>
            <span className="block text-muted">
              Measure page-speed timings (LCP, INP, CLS, FCP, TTFB). The tracking
              script loads its small v.js add-on when this is on: no change to your
              site is needed. Nothing else about the browser is collected.
            </span>
          </span>
        </label>

        <label className={cx("flex items-start gap-3 text-sm", disabled && "opacity-60")}>
          <input
            type="checkbox"
            className="mt-1"
            disabled={disabled}
            checked={heatmaps}
            onChange={(e) => setHeatmaps(e.target.checked)}
          />
          <span>
            <span className="font-medium">Collect heatmaps</span>
            <span className="block text-muted">
              Record where on the page clicks land, the window width and the page height. The tracking script loads its small
              h.js add-on when this is on: no change to your site is needed. No text, element or form value is collected.
            </span>
          </span>
        </label>

        {/* AI analyst is hidden for now; the setting is kept. */}
        <label
          className={cx(
            "hidden items-start gap-3 text-sm",
            disabled && "opacity-60",
          )}
        >
          <input
            type="checkbox"
            className="mt-1"
            disabled={disabled}
            checked={aiOn}
            onChange={(e) => setAiOn(e.target.checked)}
          />
          <span>
            <span className="font-medium">AI analyst</span>
            <span className="block text-muted">
              Let members ask questions in plain language. The analyst only sees
              the same aggregated, threshold-protected numbers as this
              dashboard; they are sent to Anthropic (Claude) to write the
              answer.
            </span>
          </span>
        </label>

        <SaveRow u={u} disabled={disabled} />
      </form>
    </Section>
  );
}

function DangerZone({ site }: { site: Site }) {
  const router = useRouter();
  const qc = useQueryClient();
  return (
    <Section title="Danger zone">
      <ConfirmDelete
        title="Delete this site"
        description={
          <>
            Stops collecting immediately, then permanently deletes the site, its
            settings and all its analytics, revenue and performance data,
            exports, insights and AI conversations, and removes the Stripe
            webhook. This can’t be undone. Backups expire within 30 days.
          </>
        }
        name={site.name}
        action="Delete site"
        onConfirm={async (confirm) => {
          await api("DELETE", `/api/v1/sites/${site.id}`, { confirm });
          await qc.invalidateQueries({
            queryKey: keys.sites(site.organization_id),
          });
          qc.removeQueries({ queryKey: keys.site(site.id) });
          router.replace(`/app?deleted=${encodeURIComponent(site.name)}`);
        }}
      />
    </Section>
  );
}

function ModeOption({
  checked,
  onChange,
  title,
  body,
}: {
  checked: boolean;
  onChange: () => void;
  title: string;
  body: string;
}) {
  return (
    <label
      className={cx(
        "flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm",
        checked ? "border-accent bg-accent-soft" : "border-border",
      )}
    >
      <input
        type="radio"
        name="identity_mode"
        className="mt-1"
        checked={checked}
        onChange={onChange}
      />
      <span>
        <span className="font-medium">{title}</span>
        <span className="mt-1 block text-muted">{body}</span>
      </span>
    </label>
  );
}
