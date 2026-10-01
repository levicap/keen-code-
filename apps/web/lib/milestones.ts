"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

// Milestone Quest: badges a site earns as it is set up and grows. The API
// measures progress and stores badges; this file holds the words.

export type QuestTrack = "setup" | "growth" | "revenue";
export type QuestUnit = "count" | "money" | "percent" | "done";

export type Quest = {
  key: string;
  track: QuestTrack;
  unit: QuestUnit;
  progress: number;
  target: number;
  earned_at: string | null;
  new?: boolean;
};

export type Milestones = { level: number; done: number; total: number; currency: string; quests: Quest[] };

export const useMilestones = (siteId: string) =>
  useQuery({
    queryKey: ["milestones", siteId],
    queryFn: () => api<Milestones>("GET", `/api/v1/sites/${siteId}/milestones`),
    staleTime: 60_000,
  });

export const TRACKS: { id: QuestTrack; title: string; blurb: string }[] = [
  { id: "setup", title: "Setup", blurb: "Get the most out of Keen Analytics." },
  { id: "growth", title: "Growth", blurb: "Grow your audience." },
  { id: "revenue", title: "Revenue", blurb: "Turn visits into money." },
];

// What each quest says and where "Do it" goes (relative to the site).
export const QUEST_COPY: Record<string, { title: string; how: string; href?: string }> = {
  install: { title: "Up and running", how: "Install the script and receive your first visit.", href: "/settings" },
  custom_event: { title: "Something happened", how: "Send your first custom event, like a signup.", href: "/settings" },
  first_goal: { title: "Eyes on the prize", how: "Create your first goal.", href: "/settings" },
  first_funnel: { title: "Mind the gap", how: "Create a funnel to see where people drop off.", href: "/funnels" },
  teammate: { title: "Better together", how: "Invite a teammate to your workspace." },
  public_dashboard: { title: "Open book", how: "Share a public dashboard link.", href: "/settings" },
  visitors_100: { title: "First hundred", how: "Reach 100 visitors in 30 days." },
  visitors_1k: { title: "A thousand faces", how: "Reach 1,000 visitors in 30 days." },
  visitors_10k: { title: "Crowd pleaser", how: "Reach 10,000 visitors in 30 days." },
  visitors_100k: { title: "Big league", how: "Reach 100,000 visitors in 30 days." },
  sources_5: { title: "Many roads", how: "Get visitors from 5 different sources in a week." },
  countries_10: { title: "Globetrotter", how: "Get visitors from 10 countries in 30 days." },
  revenue_connected: { title: "Follow the money", how: "Connect Stripe or RevenueCat.", href: "/settings?tab=integrations" },
  first_sale: { title: "First sale", how: "Get a payment credited to the visit that brought it." },
  customers_10: { title: "Ten fans", how: "Get 10 paying customers." },
  revenue_1k: { title: "First thousand", how: "Earn 1,000 in revenue." },
  conversion_2pct: { title: "Sharp shooter", how: "Convert 2% of visitors into customers in 30 days." },
  rpv_1: { title: "Gold mine", how: "Find a source earning 1 per visitor." },
};
