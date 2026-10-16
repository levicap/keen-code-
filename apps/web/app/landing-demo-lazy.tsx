"use client";

import dynamic from "next/dynamic";
import { useNearView } from "@/lib/use-near-view";

// The demo dashboard is a large interactive block; on phones it's below the
// fold. Load and render it when it's about to scroll into view, so the page's
// first load (and its headline) isn't held up hydrating it.
//
// The placeholder keeps the demo's height while its code downloads too:
// collapsing would shift the page and pull the globe below into view.
const Placeholder = () => <div aria-hidden className="h-[1100px] rounded-[18px] border border-border bg-surface/60 max-sm:h-[1450px]" />;

const LandingDemo = dynamic(() => import("./landing-demo").then((m) => m.LandingDemo), {
  ssr: false,
  loading: Placeholder,
});

export function LazyLandingDemo() {
  const [ref, near] = useNearView<HTMLDivElement>();
  return <div ref={ref}>{near ? <LandingDemo /> : <Placeholder />}</div>;
}
