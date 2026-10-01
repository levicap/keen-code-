"use client";

import type { ReactNode } from "react";
import { BadgeMedal } from "@/components/badges/badge";

// "Analytics you'll actually open": the features that bring people back
// (badges, Wrapped, Forecast Duel, the live badge), each with a small visual.
// The numbers in the visuals are examples.

function Feature({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <div className="flex flex-col overflow-hidden rounded-3xl border border-border bg-surface-2/60 p-1.5 shadow-sm">
      <div className="flex h-44 items-center justify-center overflow-hidden rounded-[1.1rem] border border-border/70 bg-surface">{children}</div>
      <div className="px-5 pt-5 pb-6">
        <h3 className="text-base font-bold">{title}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">{body}</p>
      </div>
    </div>
  );
}

export function LandingEngage() {
  return (
    <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
      <Feature title="Badges & quests" body="18 badges to unlock as your site grows, from your first visit to 100,000 visitors and your first sale. Level up as you go.">
        <div className="flex items-center -space-x-2.5">
          <BadgeMedal questKey="install" track="setup" earned size={46} />
          <BadgeMedal questKey="visitors_1k" track="growth" earned size={54} />
          <BadgeMedal questKey="first_sale" track="revenue" earned size={64} className="drop-shadow-lg" />
          <BadgeMedal questKey="countries_10" track="growth" earned size={54} />
          <BadgeMedal questKey="visitors_100k" track="growth" earned={false} size={46} />
        </div>
      </Feature>

      <Feature title="Keen Wrapped" body="Your month or year as a story: best day, top source, countries, revenue. Download the cards and share them.">
        <div className="flex h-36 w-28 flex-col justify-between rounded-2xl bg-gradient-to-br from-[#312e81] to-[#5048e5] p-3 text-left text-white shadow-lg">
          <span className="text-[8px] font-semibold tracking-widest opacity-75">YOUR BEST DAY</span>
          <span>
            <span className="block text-2xl leading-none font-extrabold">1,403</span>
            <span className="text-[9px] opacity-85">visitors on Sep 30</span>
          </span>
          <span className="text-[8px] opacity-70">Keen Analytics</span>
        </div>
      </Feature>

      <Feature title="Forecast Duel" body="Guess this week's visitors and revenue, then see who on your team came closest. Keen plays too. Can you beat it?">
        <ol className="flex w-48 flex-col gap-1.5 text-sm">
          {[
            ["You", 94, true],
            ["Sam", 81, false],
            ["Keen 🤖", 77, false],
          ].map(([name, score, me], i) => (
            <li
              key={String(name)}
              className={`flex items-center justify-between rounded-lg px-3 py-1.5 ${me ? "bg-accent/10" : "bg-surface-2/70"}`}
            >
              <span className="font-medium">
                <span className="mr-2 text-muted">{i + 1}.</span>
                {name}
              </span>
              <span className="rounded-md bg-good/15 px-1.5 py-0.5 text-[11px] font-semibold text-good tabular-nums">{score}</span>
            </li>
          ))}
        </ol>
      </Feature>

      <Feature title="Live badge for your site" body="Show visitors how many people are on your site right now with a tiny badge. Optional, one number, nothing else.">
        <div className="flex flex-col items-center gap-3">
          {[
            ["bg-white text-[#16171d] border-[#e5e7ee]", "text-[#666a79]"],
            ["bg-[#16171d] text-[#f2f3f7] border-[#2c2e38]", "text-[#a1a5b3]"],
          ].map(([pill, muted]) => (
            <span key={pill} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs ${pill}`}>
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-good opacity-60 motion-reduce:hidden" />
                <span className="relative inline-flex size-2 rounded-full bg-good" />
              </span>
              <span className="font-semibold">23 online now</span>
              <span className={muted}>· Keen Analytics</span>
            </span>
          ))}
        </div>
      </Feature>
    </div>
  );
}
