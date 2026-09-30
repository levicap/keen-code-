import { ImageResponse } from "next/og";
import { SITE_NAME } from "@/lib/site";

// The social preview (Slack, LinkedIn, X, iMessage…) for every page that
// doesn't set its own. Rendered at build time; no external fonts or images.

export const alt = `${SITE_NAME}: see which traffic makes you money, without tracking anyone`;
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
          <div style={{ width: 60, height: 60, borderRadius: 14, background: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <svg width="50" height="50" viewBox="0 0 1536 1536">
              <path d="M447 260 C390 260 310 307 310 390 L310 1152 C310 1234 367 1285 447 1285 C527 1285 583 1234 583 1152 L583 390 C583 307 504 260 447 260 Z" fill="#1240EA" />
              <path d="M583 668 L858 351 C876 330 898 321 928 321 L1229 321 C1255 321 1270 335 1274 353 C1278 372 1270 389 1256 403 L583 1014 Z" fill="#4B4EF1" />
              <path d="M698 794 L863 686 C886 671 910 679 928 697 L1248 1017 C1265 1034 1264 1056 1254 1073 C1244 1090 1227 1098 1205 1098 L881 1098 C857 1098 837 1090 821 1074 L699 952 C668 921 665 886 681 854 C687 841 693 829 698 794 Z" fill="#6A54F0" />
            </svg>
          </div>
          <div style={{ fontSize: 36, fontWeight: 700, letterSpacing: -0.5 }}>{SITE_NAME}</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
          <div style={{ fontSize: 68, fontWeight: 800, lineHeight: 1.08, letterSpacing: -2, maxWidth: 980 }}>
            See which traffic makes you money
          </div>
          <div style={{ fontSize: 40, fontWeight: 700, color: "#9d99f8" }}>without tracking anyone.</div>
        </div>
        <div style={{ display: "flex", gap: 28, fontSize: 24, color: "#c7c8d4" }}>
          {["No cookies by default", "Stripe revenue attribution", "Funnels & journeys", "About 1 KB script"].map((t) => (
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
