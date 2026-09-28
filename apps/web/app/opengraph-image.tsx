import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/site";

// The social preview (Slack, LinkedIn, X, iMessage…) for every page that
// doesn't set its own. Rendered at build time; no external fonts or images.

export const alt = `${SITE_NAME} — know which traffic generates revenue, without tracking people`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "linear-gradient(135deg, #0d0e13 0%, #1e1b4b 55%, #0d0e13 100%)",
          color: "#ffffff",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 14,
              background: "#ffffff",
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              gap: 6,
              paddingBottom: 12,
            }}
          >
            {[18, 30, 24, 36].map((h, i) => (
              <div key={i} style={{ width: 7, height: h, borderRadius: 4, background: i === 3 ? "#3b31c9" : "#5048e5" }} />
            ))}
          </div>
          <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: -0.5 }}>{SITE_NAME}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.08, letterSpacing: -2, maxWidth: 980 }}>
            Know which traffic generates revenue
          </div>
          <div style={{ fontSize: 40, fontWeight: 700, color: "#9d99f8" }}>without tracking people.</div>
        </div>
        <div style={{ display: "flex", gap: 28, fontSize: 24, color: "#c7c8d4" }}>
          {["No cookies by default", "Stripe revenue attribution", "Funnels & journeys", "Script under 1 KB"].map((t) => (
            <div key={t} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <div style={{ width: 10, height: 10, borderRadius: 5, background: "#1da391" }} />
              {t}
            </div>
          ))}
        </div>
      </div>
    ),
    size,
  );
}
