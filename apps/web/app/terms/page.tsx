import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL_EMAIL, LEGAL_ENTITY, LEGAL_JURISDICTION, TERMS_UPDATED } from "@/lib/legal";
import { SITE_NAME } from "@/lib/site";
import { DocsShell, Section, type TocItem } from "../docs/shell";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: `The terms for using ${SITE_NAME}: accounts, your data and your visitors' data, acceptable use, payments, and liability.`,
  alternates: { canonical: "/terms" },
};

const TOC: TocItem[] = [
  { id: "agreement", label: "Agreement" },
  { id: "service", label: "The service" },
  { id: "accounts", label: "Accounts" },
  { id: "your-data", label: "Your data" },
  { id: "visitors", label: "Your visitors" },
  { id: "integrations", label: "Integrations" },
  { id: "use", label: "Acceptable use" },
  { id: "plans", label: "Plans and payment" },
  { id: "ending", label: "Ending your account" },
  { id: "availability", label: "Availability" },
  { id: "liability", label: "Liability" },
  { id: "changes", label: "Changes" },
  { id: "law", label: "Governing law" },
  { id: "contact", label: "Contact" },
];

function List({ children }: { children: ReactNode }) {
  return <ul className="my-3 list-disc space-y-1.5 pl-6">{children}</ul>;
}

export default function TermsPage() {
  const updated = new Date(TERMS_UPDATED + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <DocsShell current="/terms" toc={TOC}>
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Terms of Service</h1>
      <p className="mt-2 text-sm text-muted">Last updated {updated}</p>

      <Section id="agreement" title="Agreement">
        <p>
          These terms are an agreement between you and {LEGAL_ENTITY} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) for your use of{" "}
          {SITE_NAME}, including the website, the dashboard, the tracking script, the <code>keen-analytics</code> package and the
          API (together, the &ldquo;service&rdquo;). By creating an account or using the service, you accept these terms. If you
          use the service for a company, you accept them on its behalf and confirm you are allowed to do so.
        </p>
      </Section>

      <Section id="service" title="The service">
        <p>
          {SITE_NAME} measures traffic to websites and apps you control and, if you connect a payment provider, links that traffic to
          your revenue. We may improve, change or remove features over time. When a change significantly reduces what a paid plan
          includes, we will tell you in advance.
        </p>
      </Section>

      <Section id="accounts" title="Accounts">
        <List>
          <li>You must be at least 18 years old to create an account.</li>
          <li>Give accurate information and keep it up to date.</li>
          <li>
            Keep your password safe. You are responsible for what happens in your account and in the workspaces you manage, including
            what the team members you invite do.
          </li>
          <li>Tell us promptly at {LEGAL_EMAIL} if you think someone has accessed your account without permission.</li>
        </List>
      </Section>

      <Section id="your-data" title="Your data">
        <p>
          The analytics data collected on your sites, your settings and your reports belong to you. You give us permission to store
          and process them only to run the service for you: to show your reports, send the emails you ask for, and keep the service
          secure. We don&rsquo;t sell your data or use it to advertise.
        </p>
        <p className="mt-3">
          You can export your data and delete a site, a workspace or your account at any time from the dashboard. Deleted data is
          removed from the live service; backups that still contain it expire within 30 days.
        </p>
        <p className="mt-3">
          If you turn on a public dashboard, anyone with its link can see the reports it shows. You decide whether to share one and
          can turn it off at any time.
        </p>
      </Section>

      <Section id="visitors" title="Your visitors">
        <p>
          {SITE_NAME} is built to measure websites without tracking people: by default it sets no cookies, doesn&rsquo;t store IP
          addresses and hides groups too small to be anonymous. Still, you are the one who decides to measure your site, so:
        </p>
        <List>
          <li>
            You are responsible for complying with the privacy laws that apply to your site, including telling visitors about the
            analytics in your privacy policy and asking for consent where the law requires it (for example if you turn on
            first-party storage or lower the minimum group size).
          </li>
          <li>Only install the tracking script on websites and apps you own or are allowed to measure.</li>
          <li>
            Don&rsquo;t send personal data (such as names, email addresses or phone numbers) in custom events, page addresses or
            properties. The service drops values that look like personal data, but it can&rsquo;t catch everything.
          </li>
        </List>
        <p className="mt-3">
          For personal data we process on your behalf, you are the controller and we act as your processor, following your
          instructions as set by your settings in the dashboard.
        </p>
      </Section>

      <Section id="integrations" title="Integrations">
        <p>
          When you connect Stripe, RevenueCat or another service, you authorise us to receive and read the data needed for revenue
          reports, as described in the dashboard. Your use of those services is governed by their own terms. We keep keys and secrets
          encrypted and store only amounts, currencies, products and hashed references, never names, emails or card details.
        </p>
      </Section>

      <Section id="use" title="Acceptable use">
        <p>You agree not to:</p>
        <List>
          <li>use the service to identify, profile or follow individual people, or combine it with other data to do so;</li>
          <li>break the law or infringe anyone&rsquo;s rights through the service;</li>
          <li>send fake, automated or deliberately inflated traffic or events;</li>
          <li>
            try to access other customers&rsquo; data, probe or break the service&rsquo;s security, or overload it (for example with
            excessive API requests);
          </li>
          <li>copy, resell or reverse engineer the service, except where the law allows it.</li>
        </List>
        <p className="mt-3">We may limit or suspend accounts that break these rules, and will tell you why unless the law prevents us.</p>
      </Section>

      <Section id="plans" title="Plans and payment">
        <p>
          Some features may require a paid plan. If you subscribe, the price, limits and billing period are shown before you pay.
          Subscriptions renew automatically until you cancel; you can cancel at any time and keep access until the end of the
          period you paid for. Payments are processed by Stripe. Unless the law requires otherwise, payments are non-refundable. If a
          workspace goes over its plan&rsquo;s limits or stops paying, we may pause data collection or paid features until it is
          resolved; we will warn you first in the dashboard.
        </p>
      </Section>

      <Section id="ending" title="Ending your account">
        <p>
          You can stop using the service and delete your account whenever you want. We may close accounts that seriously or
          repeatedly break these terms, or that have been inactive for a long time after we have warned you. Before closing an
          account for reasons other than a serious breach, we will give you notice and a chance to export your data.
        </p>
      </Section>

      <Section id="availability" title="Availability">
        <p>
          We work to keep the service fast and available, but it is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. We
          don&rsquo;t promise it will be uninterrupted or error-free, or that reports will be complete: blockers, bots filtering and
          privacy protections mean some visits are never counted.
        </p>
      </Section>

      <Section id="liability" title="Liability">
        <p>
          To the extent the law allows, we are not liable for indirect or consequential losses, such as lost profits, revenue or data,
          and our total liability for any claim related to the service is limited to the amount you paid us in the 12 months before
          the claim. Nothing in these terms limits liability that cannot be limited by law, such as for fraud or gross negligence, or
          your rights as a consumer where they apply.
        </p>
      </Section>

      <Section id="changes" title="Changes to these terms">
        <p>
          We may update these terms. The date at the top shows the latest version. For significant changes we will notify you by email
          or in the dashboard at least 30 days before they take effect. If you keep using the service after that, the new terms apply;
          if you don&rsquo;t agree, you can delete your account.
        </p>
      </Section>

      <Section id="law" title="Governing law">
        <p>
          These terms are governed by the laws of {LEGAL_JURISDICTION}. Disputes will be handled by the courts of{" "}
          {LEGAL_JURISDICTION}, unless the law of the country where you live as a consumer gives you the right to go to your local
          courts.
        </p>
      </Section>

      <Section id="contact" title="Contact">
        <p>
          Questions about these terms? Write to {LEGAL_EMAIL}. See also the{" "}
          <Link href="/docs/guide#privacy" className="font-medium text-accent hover:underline">
            privacy center guide
          </Link>{" "}
          for what {SITE_NAME} collects and what it never does.
        </p>
      </Section>
    </DocsShell>
  );
}
