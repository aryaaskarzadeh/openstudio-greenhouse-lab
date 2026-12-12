import { ImageResponse } from "next/og";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const dynamic = "force-static";
const size = { width: 1200, height: 630 };

/** The share image: the mark, the name, the home page message, and Studio 01's hot hours without and with the measures. */
export function GET() {
  const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), "data", "models", f), "utf8"));
  const without: number = read("studio-01-scenarios.json").scenarios.b0s0v0x0.year.hot_h;
  const withIt: number = read("studio-01-optimized.json").scenarios.b1s1v1x1.year.hot_h;
  const barH = (h: number) => Math.max(4, (h / without) * 96);

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 52,
          background: "linear-gradient(160deg, #0c2a1e 0%, #0a0a0a 70%)",
          color: "white",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
          <svg width="72" height="72" viewBox="0 0 32 32">
            <rect width="32" height="32" rx="8" fill="#13694a" />
            <circle cx="24.5" cy="8" r="2.6" fill="#ffc857" />
            <path d="M8 25V8.5M8 11.5l16.5 6.5V25M5.5 25h21" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M21.5 10.5 17 17" fill="none" stroke="#ffc857" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="1.6 1.8" />
            <path d="M15.5 24.5c-3-.6-3.6-3.4-2.8-5.6 2.5.4 3.4 2.8 2.8 5.6Z" fill="#9be3bf" />
          </svg>
          <div style={{ display: "flex", fontSize: 40, fontWeight: 700 }}>Greenhouse Lab</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", flexDirection: "column", fontSize: 64, fontWeight: 700, lineHeight: 1.08 }}>
            <div style={{ display: "flex" }}>
              <span style={{ color: "#86dcb1" }}>Keep your plants in range</span>
            </div>
            <div style={{ display: "flex" }}>all year</div>
          </div>
          <div style={{ display: "flex", fontSize: 30, color: "#b5c2bb" }}>
            Free, open-source greenhouse tools for OpenStudio
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 40 }}>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 24 }}>
            {[
              { label: "Without", value: without, color: "#e0574a" },
              { label: "With Greenhouse Lab", value: withIt, color: "#3fae7c" },
            ].map((b) => (
              <div key={b.label} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
                <div style={{ display: "flex", fontSize: 30, fontWeight: 700, color: b.color }}>{b.value.toLocaleString("en-US")}</div>
                <div style={{ width: 120, height: barH(b.value), background: b.color, borderRadius: 6 }} />
                <div style={{ display: "flex", fontSize: 20, color: "#b5c2bb" }}>{b.label}</div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexDirection: "column", marginLeft: "auto", fontSize: 26, color: "#b5c2bb", gap: 6 }}>
            <div style={{ display: "flex" }}>Studio 01: hours above 35 °C per year</div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
