import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { LEGAL_EMAIL, LEGAL_ENTITY, LEGAL_JURISDICTION, PRIVACY_UPDATED } from "@/lib/legal";
import { SITE_NAME } from "@/lib/site";
import { DocsShell, Section, type TocItem } from "../docs/shell";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: `How ${SITE_NAME} handles your account data, Google data from Sign in with Google and Search Console, and your website visitors' data.`,
  alternates: { canonical: "/privacy" },
};

const TOC: TocItem[] = [
  { id: "summary", label: "Summary" },
  { id: "who", label: "Who we are" },
  { id: "account", label: "Your account" },
  { id: "google", label: "Google data" },
  { id: "visitors", label: "Your visitors" },
  { id: "cookies", label: "Cookies" },
  { id: "providers", label: "Service providers" },
  { id: "retention", label: "How long we keep data" },
  { id: "security", label: "Security" },
  { id: "rights", label: "Your rights" },
  { id: "changes", label: "Changes" },
  { id: "contact", label: "Contact" },
];

function List({ children }: { children: ReactNode }) {
  return <ul className="my-3 list-disc space-y-1.5 pl-6">{children}</ul>;
}

export default function PrivacyPage() {
  const updated = new Date(PRIVACY_UPDATED + "T00:00:00Z").toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (
    <DocsShell current="/privacy" toc={TOC}>
      <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Privacy Policy</h1>
      <p className="mt-2 text-sm text-muted">Last updated {updated}</p>

      <Section id="summary" title="Summary">
        <List>
          <li>We collect what we need to run your account, and nothing to advertise to you. We never sell data.</li>
          <li>
            If you connect Google, we use your Google data only to sign you in or to show you your own Search Console reports. It is
            read-only, never sold, never used for ads, and never used to train AI models.
          </li>
          <li>
            On your websites, {SITE_NAME} measures visits without cookies by default and never stores visitors&rsquo; IP addresses.
          </li>
        </List>
      </Section>

      <Section id="who" title="Who we are">
        <p>
          {SITE_NAME} is operated by {LEGAL_ENTITY} (&ldquo;we&rdquo;, &ldquo;us&rdquo;). For your account data we are the
          controller. For the analytics we collect on your websites, you are the controller and we process that data for you,
          following your instructions and our{" "}
          <Link href="/terms" className="font-medium text-accent hover:underline">
            Terms of Service
          </Link>
          .
        </p>
      </Section>

      <Section id="account" title="Your account">
        <p>When you create and use an account, we keep:</p>
        <List>
          <li>your email address, name, and optionally your company and date of birth (to confirm you are 18 or older);</li>
          <li>your password, stored only as a salted hash we cannot reverse;</li>
          <li>your workspaces, sites, settings, team members and invitations;</li>
          <li>a record of security-relevant actions (sign-ins, setting changes) in your workspace&rsquo;s audit log;</li>
          <li>if you subscribe, your plan and billing status. Card details are handled by Stripe and never reach us.</li>
        </List>
        <p>
          We use this to provide the service, send account emails (confirmation, password reset, invitations, a welcome email), keep
          the service secure, and comply with the law. Our legal basis is the contract with you, and our legitimate interest in
          keeping the service secure.
        </p>
      </Section>

      <Section id="google" title="Google data">
        <p>{SITE_NAME} offers two optional Google connections.</p>
        <p className="mt-3 font-semibold">Sign in with Google</p>
        <p>
          We receive your Google account ID, your email address (and whether Google has verified it) and your name. We use them only to
          create your account and sign you in. We don&rsquo;t request your contacts, files or anything else.
        </p>
        <p className="mt-3 font-semibold">Google Search Console</p>
        <p>
          If a site admin connects Search Console, we ask Google for read-only access to Search Console data
          (<code>webmasters.readonly</code>). With it we:
        </p>
        <List>
          <li>list the Search Console properties your Google account can read, so you can choose the one for your site;</li>
          <li>
            read search performance for that property (search queries, pages, clicks, impressions, click-through rate and average
            position) and show it only to members of that site&rsquo;s workspace in your dashboard.
          </li>
        </List>
        <p>
          We store the access Google grants (a refresh token), encrypted, until you disconnect. Search Console reports are fetched when
          you open them and kept in memory for up to 15 minutes. They aren&rsquo;t saved to our databases. We never change anything in
          your Search Console. You can disconnect at any time in your site&rsquo;s settings, or revoke access in your Google account at{" "}
          <a href="https://myaccount.google.com/permissions" className="font-medium text-accent hover:underline">
            myaccount.google.com/permissions
          </a>
          . Disconnecting deletes the stored token.
        </p>
        <p className="mt-3 rounded-xl border border-border bg-surface-2/60 p-4">
          {SITE_NAME}&rsquo;s use and transfer of information received from Google APIs to any other app will adhere to the{" "}
          <a
            href="https://developers.google.com/terms/api-services-user-data-policy"
            className="font-medium text-accent hover:underline"
          >
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. We don&rsquo;t use Google user data for advertising, don&rsquo;t sell it or share it
          with third parties (other than as needed to run the service, or as required by law), don&rsquo;t use it to train AI models,
          and don&rsquo;t let people read it except with your permission, for security, or as required by law.
        </p>
      </Section>

      <Section id="visitors" title="Your visitors">
        <p>When you add {SITE_NAME} to a website or app, the tracking script and API collect, by default:</p>
        <List>
          <li>the page path (without query strings, except campaign tags), the referring website&rsquo;s domain and campaign tags;</li>
          <li>the country and region, and the device, browser and operating system families;</li>
          <li>how far a page was scrolled, and custom events you choose to send;</li>
          <li>
            if you turn them on: page-speed timings (Core Web Vitals) and where on a page clicks land (heatmaps; positions only, never
            text or form input).
          </li>
        </List>
        <p>
          The IP address and browser details are used only for a moment to work out the location and device, and are never stored.
          Visitors are counted with a hash that changes every day, without cookies, unless you turn on first-party storage. Groups too
          small to be anonymous are hidden by default. We never follow people across websites, and never sell or share this data.
          See the{" "}
          <Link href="/docs/guide#privacy" className="font-medium text-accent hover:underline">
            privacy center guide
          </Link>{" "}
          for details. You are responsible for telling your visitors about your analytics in your own privacy policy.
        </p>
      </Section>

      <Section id="cookies" title="Cookies">
        <p>
          Our dashboard uses one essential cookie to keep you signed in, and short-lived cookies during Google sign-in to protect it.
          Your browser also stores a small &ldquo;signed in&rdquo; flag so our pages can show the right buttons. We use no advertising
          or third-party tracking cookies. Our own website is measured with {SITE_NAME}, without cookies.
        </p>
      </Section>

      <Section id="providers" title="Service providers">
        <p>We use a few providers to run the service, under agreements that protect your data:</p>
        <List>
          <li>hosting for the website (Vercel) and for our servers and databases;</li>
          <li>an email provider to send account emails;</li>
          <li>Stripe for payments, if you subscribe;</li>
          <li>Google, if you use Sign in with Google or Search Console.</li>
        </List>
        <p>Some providers may process data outside your country, with appropriate safeguards such as standard contractual clauses.</p>
      </Section>

      <Section id="retention" title="How long we keep data">
        <List>
          <li>Account data: while your account exists. When you delete it, we delete it, except what the law requires us to keep.</li>
          <li>Website analytics: for the retention periods set in each site&rsquo;s settings, then deleted automatically.</li>
          <li>Search Console access: until you disconnect it or delete the site.</li>
          <li>Encrypted backups: up to 30 days.</li>
        </List>
      </Section>

      <Section id="security" title="Security">
        <p>
          Data is encrypted in transit. Secrets such as payment and Google tokens are encrypted at rest. Access to production systems
          is limited to the people who run the service.
        </p>
      </Section>

      <Section id="rights" title="Your rights">
        <p>
          You can access, correct, export and delete your data. Most of this is available in the dashboard: export a site&rsquo;s data
          from its settings, or delete your account from your account page. You can also object to some processing, ask us to
          restrict it, and complain to your data protection authority. To exercise any right, write to {LEGAL_EMAIL}.
        </p>
      </Section>

      <Section id="changes" title="Changes to this policy">
        <p>
          We may update this policy. The date at the top shows the latest version. For significant changes we will notify you by email
          or in the dashboard.
        </p>
      </Section>

      <Section id="contact" title="Contact">
        <p>
          Questions or requests: {LEGAL_EMAIL}. {LEGAL_ENTITY}, {LEGAL_JURISDICTION}.
        </p>
      </Section>
    </DocsShell>
  );
}
