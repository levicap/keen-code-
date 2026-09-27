"use client";

import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { InstallSnippet } from "@/components/snippet";
import { Alert, Button, Card, Field, Input, PageHeader, Select, Spinner } from "@/components/ui";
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
      <>
        <PageHeader title="Install the script" description={`${created.name} is ready. Add the snippet to start collecting data.`} />
        <Card className="flex flex-col gap-5 p-6">
          <InstallSnippet site={created} />
          <div className="flex gap-2">
            <Link href={`/app/sites/${created.id}`}>
              <Button>Go to dashboard</Button>
            </Link>
            <Link href={`/app/sites/${created.id}/settings`}>
              <Button variant="secondary">Privacy settings</Button>
            </Link>
          </div>
        </Card>
      </>
    );
  }

  if (home.isPending) return <Spinner />;
  if (!home.data) return <Alert>Your account has no workspace. Contact support.</Alert>;

  return (
    <>
      <PageHeader title="Add a website" />
      <Card className="max-w-lg p-6">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const site = await api<Site>("POST", `/api/v1/orgs/${orgId}/sites`, { domain, name, timezone, currency });
              await qc.invalidateQueries({ queryKey: keys.sites(orgId) });
              setCreated(site);
            });
          }}
        >
          {error && <Alert>{error}</Alert>}
          <Field label="Domain" htmlFor="domain" error={fields.domain} hint="You can add more domains later.">
            <Input id="domain" placeholder="example.com" required value={domain} onChange={(e) => setDomain(e.target.value)} />
          </Field>
          <Field label="Name" htmlFor="name" error={fields.name} hint="Defaults to the domain.">
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Reporting timezone" htmlFor="timezone" error={fields.timezone}>
              <Input id="timezone" value={timezone} onChange={(e) => setTimezone(e.target.value)} />
            </Field>
            <Field label="Currency" htmlFor="currency" error={fields.currency}>
              <Select id="currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
          </div>
          <Button type="submit" loading={pending} className="self-start">
            Create website
          </Button>
        </form>
      </Card>
    </>
  );
}
