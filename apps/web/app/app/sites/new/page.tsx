"use client";

import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { InstallSnippet } from "@/components/snippet";
import { Alert, Button, Card, Field, Input, Select, Spinner, cx } from "@/components/ui";
import { api, type Site } from "@/lib/api";
import { useSubmit } from "@/lib/forms";
import { keys, useHomeOrg } from "@/lib/queries";

const CURRENCIES = ["EUR", "USD", "GBP", "CHF", "CAD", "AUD", "SEK", "NOK", "DKK", "PLN", "JPY"];

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export default function NewSitePage() {
  const home = useHomeOrg();
  const orgId = home.data?.id ?? "";
  const qc = useQueryClient();
  const { pending, error, fields, run } = useSubmit();
  const [domain, setDomain] = useState("");
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState(browserTimezone);
  const [currency, setCurrency] = useState("EUR");
  const [created, setCreated] = useState<Site | null>(null);

  if (created) {
    return (
      <div className="flex flex-col gap-7">
        <Steps current={2} />
        <Card className="flex flex-col gap-6 p-6 sm:p-8">
          <div>
            <p className="mb-1.5 text-[13px] font-semibold text-accent">Setup · 1 of 3 done</p>
            <h1 className="text-[26px] font-bold tracking-[-0.02em]">Install the script</h1>
            <p className="mt-1.5 text-[14.5px] text-muted">{created.name} is ready. Add the snippet to start collecting data.</p>
          </div>
          <InstallSnippet site={created} />
          <div className="flex flex-wrap items-center gap-2.5">
            <Link href={`/app/sites/${created.id}`}>
              <Button className="h-11! px-5!">
                Go to dashboard
                <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Button>
            </Link>
            <Link href={`/app/sites/${created.id}/settings`}>
              <Button variant="secondary" className="h-11!">
                Privacy settings
              </Button>
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-3.5 rounded-[14px] border border-border p-4">
            <span aria-hidden className="flex size-7 shrink-0 items-center justify-center rounded-full border-[1.5px] border-border text-[13px] font-bold text-muted">
              3
            </span>
            <div className="min-w-0 flex-[1_1_240px]">
              <p className="text-[15px] font-semibold">
                Attribute revenue <span className="font-normal text-muted">(optional)</span>
              </p>
              <p className="mt-0.5 text-[13.5px] text-muted">See which channels and pages bring paying customers.</p>
            </div>
            <Link
              href={`/app/sites/${created.id}/revenue`}
              className="inline-flex h-9 items-center rounded-[10px] border border-border bg-surface px-3.5 text-[13px] font-semibold hover:bg-surface-2"
            >
              Connect Stripe or RevenueCat
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  if (home.isPending) return <Spinner />;
  if (!home.data) return <Alert>Your account has no workspace. Contact support.</Alert>;

  return (
    <div className="flex flex-col gap-7">
      <Steps current={1} />
      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[999_1_520px] p-6 sm:p-8">
          <form
            className="flex flex-col gap-[22px]"
            onSubmit={(e) => {
              e.preventDefault();
              run(async () => {
                const site = await api<Site>("POST", `/api/v1/orgs/${orgId}/sites`, { domain, name, timezone, currency });
                await qc.invalidateQueries({ queryKey: keys.sites(orgId) });
                setCreated(site);
              });
            }}
          >
            <div>
              <h1 className="text-[26px] font-bold tracking-[-0.02em]">Add a website</h1>
              <p className="mt-1.5 text-[14.5px] text-muted">Takes about two minutes. You can change all of this later in Settings.</p>
            </div>
            {error && <Alert>{error}</Alert>}
            <Field label="Domain" htmlFor="domain" error={fields.domain} hint="Just the domain. You can add more domains later.">
              <div className="flex h-11 overflow-hidden rounded-xl border border-border bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-(--ring) has-[[aria-invalid=true]]:border-danger">
                <span aria-hidden className="flex items-center border-r border-border bg-surface-2/60 px-3 text-[14.5px] text-muted">
                  https://
                </span>
                <Input
                  id="domain"
                  placeholder="example.com"
                  required
                  aria-invalid={fields.domain ? true : undefined}
                  className="h-full! rounded-none! border-0! focus:ring-0!"
                  value={domain}
                  onChange={(e) => setDomain(e.target.value)}
                />
              </div>
            </Field>
            <Field label="Display name" htmlFor="name" error={fields.name} hint="Defaults to the domain. Edit it any time.">
              <Input id="name" placeholder={suggestedName(domain)} value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-4">
              <div className="min-w-0 flex-[2_1_260px]">
                <Field label="Reporting timezone" htmlFor="timezone" error={fields.timezone} hint="Decides where “today” starts and ends in your reports.">
                  <Input id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
                </Field>
              </div>
              <div className="min-w-0 flex-[1_1_160px]">
                <Field label="Currency" htmlFor="currency" error={fields.currency} hint="Used for revenue.">
                  <Select id="currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    {CURRENCIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1.5">
              <Button type="submit" loading={pending} className="h-11! px-5! text-[15px]!">
                Continue to install
                <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Button>
              <span className="text-[13px] text-muted">Next: copy one line into your site’s &lt;head&gt;</span>
            </div>
          </form>
        </Card>

        <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-3.5">
          <Card className="flex flex-col gap-3.5 p-[22px]">
            <p className="text-[15px] font-semibold">What you get</p>
            <ul className="flex flex-col gap-3 text-sm">
              {[
                "Visitors, sources and pages in real time",
                "Revenue by channel once Stripe or RevenueCat is connected",
                "Funnels, heatmaps, Web Vitals and AI insights",
              ].map((t) => (
                <li key={t} className="flex gap-2.5">
                  <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 size-4 shrink-0 text-good">
                    <path d="M5 12l5 5L20 7" />
                  </svg>
                  {t}
                </li>
              ))}
            </ul>
          </Card>
          <div className="flex items-start gap-3 rounded-[18px] bg-surface-2 px-[22px] py-[18px]">
            <svg aria-hidden viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mt-px size-[18px] shrink-0">
              <path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5l8-3z" />
            </svg>
            <p className="text-[13.5px]">Cookieless by default. No consent banner needed for most sites.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

// The name the API gives a site when none is entered: its domain.
function suggestedName(domain: string) {
  return domain.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "") || undefined;
}

const STEPS = ["Add site", "Install script", "Attribute revenue (optional)"];

function Steps({ current }: { current: number }) {
  return (
    <ol aria-label="Setup steps" className="flex flex-wrap gap-2">
      {STEPS.map((label, i) => {
        const n = i + 1;
        const state = n < current ? "done" : n === current ? "current" : "todo";
        return (
          <li key={label} aria-current={state === "current" ? "step" : undefined} className="flex min-w-0 flex-[1_1_200px] flex-col gap-2">
            <span aria-hidden className={cx("h-1 rounded-full", state === "todo" ? "bg-border" : "bg-accent")} />
            <span className={cx("text-[13px]", state === "current" ? "font-semibold text-accent" : "font-medium text-muted")}>
              {n} · {label}
              {state === "done" && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
