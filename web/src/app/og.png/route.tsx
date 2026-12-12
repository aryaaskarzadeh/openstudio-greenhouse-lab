import { ImageResponse } from "next/og";
import { getWorldIndex } from "@/lib/world";

export const dynamic = "force-static";
const size = { width: 1200, height: 630 };

/** The share image: the mark, the name, and hot hours without and with the measures in six cities. */
export function GET() {
  const pick = ["rasht", "tehran", "dubai", "beijing", "almeria", "denver"];
  const cities = getWorldIndex().cities.filter((c) => pick.includes(c.key));
  const max = Math.max(...cities.map((c) => c.without.hours_above_35));

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: 64,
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
          <div style={{ display: "flex", flexDirection: "column", fontSize: 70, fontWeight: 700, lineHeight: 1.08 }}>
            <div style={{ display: "flex" }}>
              <span style={{ color: "#86dcb1", marginRight: 24 }}>Greenhouse</span>
              <span>measures</span>
            </div>
            <div style={{ display: "flex" }}>for OpenStudio</div>
          </div>
          <div style={{ display: "flex", fontSize: 30, color: "#b5c2bb" }}>
            Thermal mass, shade and summer ventilation, tested in 21 cities
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 28 }}>
          {cities.map((c) => (
            <div key={c.key} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 120 }}>
                <div style={{ width: 26, height: Math.max(4, (c.without.hours_above_35 / max) * 120), background: "#e0574a", borderRadius: 4 }} />
                <div style={{ width: 26, height: Math.max(4, (c.with.hours_above_35 / max) * 120), background: "#3fae7c", borderRadius: 4 }} />
              </div>
              <div style={{ display: "flex", fontSize: 20, color: "#b5c2bb" }}>{c.label}</div>
            </div>
          ))}
          <div style={{ display: "flex", flexDirection: "column", marginLeft: "auto", fontSize: 22, color: "#b5c2bb", gap: 6 }}>
            <div style={{ display: "flex" }}>Hours above 35 °C per year</div>
            <div style={{ display: "flex", gap: 16 }}>
              <span style={{ color: "#e0574a" }}>without</span>
              <span style={{ color: "#3fae7c" }}>with Greenhouse Lab</span>
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
