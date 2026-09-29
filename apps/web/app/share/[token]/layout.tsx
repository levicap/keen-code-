import type { Metadata } from "next";
import type { ReactNode } from "react";

// Public dashboards are shared by link; keep them out of search results.
export const metadata: Metadata = {
  title: "Public dashboard",
  robots: { index: false, follow: false },
};

export default function ShareLayout({ children }: { children: ReactNode }) {
  return children;
}
