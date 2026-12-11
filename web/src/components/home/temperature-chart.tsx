import type { CaseStudy } from "@/lib/case-study";

const W = 640;
const H = 250;
const pad = { top: 14, right: 12, bottom: 26, left: 34 };
const yMax = 60;

function x(i: number, n: number) {
  return pad.left + (i / (n - 1)) * (W - pad.left - pad.right);
}

function y(v: number) {
  return pad.top + (1 - v / yMax) * (H - pad.top - pad.bottom);
}

function path(values: number[]) {
  return values
    .map((v, i) => `${i ? "L" : "M"}${x(i, values.length).toFixed(1)},${y(v).toFixed(1)}`)
    .join("");
}

/**
 * The teaching run's hourly sunspace and outdoor temperatures as an SVG drawn
 * at build time: no chart library, no script. Time runs left to right in
 * either language.
 */
export function TemperatureChart({
  data,
  label,
  limitLabel,
}: {
  data: CaseStudy;
  label: string;
  limitLabel: string;
}) {
  const n = data.sunspace.length;
  const peakX = x(data.peak.index, n);
  const peakY = y(data.peak.sunspace);
  const days = data.dates
    .map((d, i) => ({ d: d.slice(0, 5), i }))
    .filter(({ i }) => i % 24 === 0);

  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${W} ${H}`}
      direction="ltr"
      className="h-auto w-full overflow-visible font-mono text-[11px]"
    >
      {[0, 20, 40, 60].map((t) => (
        <g key={t}>
          <line
            x1={pad.left}
            x2={W - pad.right}
            y1={y(t)}
            y2={y(t)}
            className="stroke-fd-border"
            strokeWidth={1}
          />
          <text x={pad.left - 8} y={y(t) + 4} textAnchor="end" className="fill-fd-muted-foreground">
            {t}
          </text>
        </g>
      ))}
      {days.map(({ d, i }) => (
        <text
          key={d}
          x={x(i, n) + 4}
          y={H - 6}
          className="fill-fd-muted-foreground"
        >
          {d}
        </text>
      ))}
      <line
        x1={pad.left}
        x2={W - pad.right}
        y1={y(data.limit)}
        y2={y(data.limit)}
        stroke="var(--heat-color)"
        strokeDasharray="5 5"
        strokeWidth={1.25}
      >
        <title>{limitLabel}</title>
      </line>
      <path d={path(data.outdoor)} fill="none" stroke="var(--outdoor-color)" strokeWidth={1.75} />
      <path
        d={`${path(data.sunspace)}L${x(n - 1, n)},${y(0)}L${x(0, n)},${y(0)}Z`}
        className="fill-fd-primary/10"
      />
      <path
        d={path(data.sunspace)}
        fill="none"
        className="stroke-fd-primary"
        strokeWidth={2.25}
        strokeLinejoin="round"
      />
      <line
        x1={peakX}
        x2={peakX}
        y1={peakY}
        y2={y(0)}
        className="stroke-fd-primary/50"
        strokeDasharray="2 3"
      />
      <circle cx={peakX} cy={peakY} r={5} className="fill-fd-background stroke-fd-primary" strokeWidth={2.5} />
    </svg>
  );
}
