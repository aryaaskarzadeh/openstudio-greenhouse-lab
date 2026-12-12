"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "cn";
import { ArrowUpRight, Check, Copy, Download, FileArchive, LocateFixed, MapPin, Search, X } from "lucide-react";
import { localePath, type Locale } from "@/lib/i18n";
import type { WeatherStation } from "@/lib/weather";

const SOURCE_HOST = "climate.onebuilding.org";

const REGIONS = ["asia", "europe", "africa", "north-america", "south-america", "pacific"] as const;

const t = {
  en: {
    search: "City, province, country, WMO number, or lat, lon",
    searchLabel: "Search weather stations",
    region: "Region",
    zone: "Climate zone",
    all: "All",
    near: "Near me",
    locating: "Locating…",
    noLocation: "Your browser did not share a location. Type latitude, longitude in the search box instead.",
    nearNote: "Sorted by distance. Your location stays in your browser.",
    showing: (n: number, total: number) => `${n} of ${total} stations`,
    none: "No station matches. Try a nearby larger city, or the full list on climate.onebuilding.org.",
    clear: "Clear filters",
    download: "Download ZIP",
    from: "from",
    copy: "Copy link",
    copied: "Link copied",
    other: "Other periods",
    allYears: "all years",
    stationList: "Station list",
    explorer: "In the climate explorer",
    location: "Location",
    elevation: "Elevation",
    winter: "Winter design (99.6%)",
    summer: "Summer design (0.4%)",
    degreeDays: "Degree-days, base 18 °C",
    heating: "heating",
    cooling: "cooling",
    inZip: "In the ZIP",
    km: "km away",
    mb: "MB",
    m: "m",
    north: "N",
    south: "S",
    east: "E",
    west: "W",
    checked: "Links checked on",
    regions: {
      asia: "Asia",
      europe: "Europe",
      africa: "Africa",
      "north-america": "North and Central America",
      "south-america": "South America",
      pacific: "South-west Pacific",
    } as Record<string, string>,
    zones: ["Extremely hot", "Very hot", "Hot", "Warm", "Mixed", "Cool", "Cold", "Very cold", "Subarctic"],
    moisture: { A: "humid", B: "dry", C: "marine" } as Record<string, string>,
    noZone: "No ASHRAE zone",
  },
  fa: {
    search: "شهر، استان، کشور، شمارهٔ WMO یا عرض، طول",
    searchLabel: "جست‌وجوی ایستگاه‌های هواشناسی",
    region: "منطقه",
    zone: "اقلیم",
    all: "همه",
    near: "نزدیک من",
    locating: "در حال یافتن…",
    noLocation: "مرورگر موقعیت را نداد. عرض و طول جغرافیایی را در کادر جست‌وجو بنویسید.",
    nearNote: "به ترتیب فاصله. موقعیت شما فقط در مرورگر خودتان می‌ماند.",
    showing: (n: number, total: number) => `${n.toLocaleString("fa-IR")} از ${total.toLocaleString("fa-IR")} ایستگاه`,
    none: "ایستگاهی پیدا نشد. شهر بزرگ‌تر نزدیک را امتحان کنید یا فهرست کامل climate.onebuilding.org را ببینید.",
    clear: "پاک کردن فیلترها",
    download: "دانلود ZIP",
    from: "از",
    copy: "کپی پیوند",
    copied: "پیوند کپی شد",
    other: "دوره‌های دیگر",
    allYears: "همهٔ سال‌ها",
    stationList: "فهرست ایستگاه‌ها",
    explorer: "در کاوشگر اقلیم",
    location: "موقعیت",
    elevation: "ارتفاع",
    winter: "طراحی زمستان (۹۹٫۶٪)",
    summer: "طراحی تابستان (۰٫۴٪)",
    degreeDays: "درجه‌روز، پایهٔ ۱۸ درجه",
    heating: "گرمایش",
    cooling: "سرمایش",
    inZip: "درون ZIP",
    km: "کیلومتر فاصله",
    mb: "مگابایت",
    m: "متر",
    north: "شمالی",
    south: "جنوبی",
    east: "شرقی",
    west: "غربی",
    checked: "پیوندها بررسی‌شده در",
    regions: {
      asia: "آسیا",
      europe: "اروپا",
      africa: "آفریقا",
      "north-america": "آمریکای شمالی و مرکزی",
      "south-america": "آمریکای جنوبی",
      pacific: "اقیانوسیه",
    } as Record<string, string>,
    zones: ["بسیار بسیار گرم", "بسیار گرم", "گرم", "نیمه‌گرم", "معتدل", "خنک", "سرد", "بسیار سرد", "نیمه‌قطبی"],
    moisture: { A: "مرطوب", B: "خشک", C: "دریایی" } as Record<string, string>,
    noZone: "بدون منطقهٔ ASHRAE",
  },
};

type Text = (typeof t)["en"] | (typeof t)["fa"];

const FA_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/** Lower case, no accents, Persian and Arabic letters and digits made the same, no ZWNJ. */
function normalize(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[٫]/g, ".")
    .replace(/[،]/g, ",")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[‌‏‎]/g, "")
    .replace(/[-_.]/g, " ")
    .toLowerCase()
    .trim();
}

/** "35.7, 51.4" or "35.7 51.4" (any digits) as coordinates. */
function parseCoords(q: string): [number, number] | null {
  const s = q
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/٫/g, ".")
    .replace(/،/g, ",");
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(s);
  if (!m) return null;
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}

/** Great-circle distance in km. */
function distance([lat1, lon1]: [number, number], [lat2, lon2]: [number, number]) {
  const r = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * r) / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(((lon2 - lon1) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

function num(lang: Locale, n: number, digits = 0) {
  return n.toLocaleString(lang === "fa" ? "fa-IR" : "en", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

function year(lang: Locale, n: number) {
  return n.toLocaleString(lang === "fa" ? "fa-IR" : "en", { useGrouping: false });
}

function periodLabel(lang: Locale, period: string, l: Text) {
  if (period === "all") return `TMYx (${l.allYears})`;
  const [a, b] = period.split("-").map(Number);
  return `TMYx ${year(lang, a)}–${year(lang, b)}`;
}

function zoneName(lang: Locale, zone: string) {
  const l = t[lang];
  const thermal = l.zones[Number(zone[0])] ?? "";
  const moist = zone[1] ? l.moisture[zone[1]] : "";
  return moist ? `${thermal}${lang === "fa" ? "، " : ", "}${moist}` : thermal;
}

function CopyLink({ url, l }: { url: string; l: Text }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <button
      type="button"
      title={url}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
        } catch {
          return;
        }
        setDone(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setDone(false), 1800);
      }}
      className="inline-flex items-center gap-1.5 rounded-md border border-fd-border bg-fd-background px-2.5 py-1.5 text-sm font-medium text-fd-muted-foreground transition-colors hover:border-fd-primary/40 hover:text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-primary"
    >
      {done ? <Check aria-hidden className="size-3.5 text-fd-primary" /> : <Copy aria-hidden className="size-3.5" />}
      <span aria-live="polite">{done ? l.copied : l.copy}</span>
    </button>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-lg border border-fd-border bg-fd-background px-2.5 py-1.5">
      <dt className="truncate text-[11px] leading-4 text-fd-muted-foreground" title={label}>
        {label}
      </dt>
      <dd className="text-sm font-semibold tabular-nums text-fd-foreground">{children}</dd>
    </div>
  );
}

function StationCard({ s, lang, l, km }: { s: WeatherStation; lang: Locale; l: Text; km: number | null }) {
  const [main, ...rest] = s.downloads;
  const where = [s.province?.[lang], s.country_name[lang]].filter(Boolean).join(lang === "fa" ? "، " : ", ");
  const lat = `${num(lang, Math.abs(s.lat), 2)}° ${s.lat >= 0 ? l.north : l.south}`;
  const lon = `${num(lang, Math.abs(s.lon), 2)}° ${s.lon >= 0 ? l.east : l.west}`;
  return (
    <li id={s.id} className="flex scroll-mt-24 flex-col gap-3 rounded-xl border border-fd-border bg-fd-card p-4 target:border-fd-primary/50 target:ring-2 target:ring-fd-primary/20">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <div className="min-w-0">
          <h3 className="text-base font-semibold leading-6 text-fd-foreground">
            <a href={`#${s.id}`} className="hover:underline">
              {s.name[lang]}
            </a>
          </h3>
          <p className="text-sm text-fd-muted-foreground">
            {where}
            {km != null ? (
              <>
                {" · "}
                <bdi className="tabular-nums">{num(lang, km)}</bdi> {l.km}
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {s.climate_zone ? (
            <span
              title={`ASHRAE 169: ${zoneName(lang, s.climate_zone)}`}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[11px] font-medium leading-4 text-fd-primary"
            >
              <bdi dir="ltr" className="font-semibold">ASHRAE {s.climate_zone}</bdi>
              <span>{zoneName(lang, s.climate_zone)}</span>
            </span>
          ) : null}
          {s.koppen ? (
            <span title="Köppen" className="inline-flex rounded-full bg-fd-muted px-2 py-0.5 text-[11px] font-medium leading-4 text-fd-muted-foreground">
              <bdi dir="ltr">Köppen {s.koppen}</bdi>
            </span>
          ) : null}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-2">
        <Fact label={l.location}>
          <bdi className="block whitespace-nowrap">{lat}</bdi>
          <bdi className="block whitespace-nowrap">{lon}</bdi>
        </Fact>
        <Fact label={l.elevation}>
          <bdi>
            {num(lang, s.elevation)} {l.m}
          </bdi>
        </Fact>
        <Fact label={l.winter}>{s.heating_db != null ? <bdi dir="ltr">{num(lang, s.heating_db, 1)} °C</bdi> : "–"}</Fact>
        <Fact label={l.summer}>{s.cooling_db != null ? <bdi dir="ltr">{num(lang, s.cooling_db, 1)} °C</bdi> : "–"}</Fact>
      </dl>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-fd-muted-foreground">
        {s.hdd18 != null && s.cdd18 != null ? (
          <span>
            {l.degreeDays}: {l.heating} <bdi className="font-medium tabular-nums text-fd-foreground">{num(lang, s.hdd18)}</bdi> · {l.cooling}{" "}
            <bdi className="font-medium tabular-nums text-fd-foreground">{num(lang, s.cdd18)}</bdi>
          </span>
        ) : null}
        <span className="inline-flex flex-wrap items-center gap-1">
          {l.inZip}:
          {s.files.map((f) => (
            <bdi key={f} className="rounded bg-fd-muted px-1.5 py-px font-mono text-[10.5px] uppercase text-fd-foreground/80">
              {f}
            </bdi>
          ))}
        </span>
        <bdi dir="ltr" className="font-mono text-[11px]">
          {s.station} · WMO {s.wmo}
        </bdi>
      </div>

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
        <a
          href={main.url}
          rel="noreferrer"
          className="group inline-flex w-full flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-md bg-fd-primary px-3 py-1.5 text-sm font-medium text-fd-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fd-primary sm:w-auto"
        >
          <Download aria-hidden className="size-4 transition-transform group-hover:translate-y-0.5 motion-reduce:transition-none" />
          <span className="whitespace-nowrap">{l.download}</span>
          <span className="whitespace-nowrap font-normal opacity-85">
            <bdi>{periodLabel(lang, main.period, l)}</bdi> · <bdi>{num(lang, s.zip_bytes / 1048576, 1)}</bdi> {l.mb}
          </span>
        </a>
        <CopyLink url={main.url} l={l} />
        {s.explorer ? (
          <Link
            href={`${localePath(lang, "/")}?city=${s.explorer}#climate`}
            className="inline-flex items-center gap-1 rounded-md border border-fd-border bg-fd-background px-2.5 py-1.5 text-sm font-medium transition-colors hover:border-fd-primary/40 hover:text-fd-primary"
          >
            <MapPin aria-hidden className="size-3.5" />
            {l.explorer}
          </Link>
        ) : null}
      </div>

      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fd-muted-foreground">
        <span>
          {l.from} <bdi dir="ltr">{SOURCE_HOST}</bdi>
        </span>
        {rest.length ? (
          <>
            <span aria-hidden>·</span>
            <span>{l.other}:</span>
            {rest.map((d) => (
              <a key={d.period} href={d.url} rel="noreferrer" className="font-medium text-fd-foreground/85 underline decoration-fd-border underline-offset-2 hover:text-fd-primary hover:decoration-fd-primary">
                <bdi>{periodLabel(lang, d.period, l).replace("TMYx ", "")}</bdi>
              </a>
            ))}
          </>
        ) : null}
        <span aria-hidden>·</span>
        <a href={s.page} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-fd-foreground/85 hover:text-fd-primary">
          {l.stationList}
          <ArrowUpRight aria-hidden className="size-3 rtl:-scale-x-100" />
        </a>
      </p>
    </li>
  );
}

const selectClass =
  "h-9 min-w-0 rounded-md border border-fd-border bg-fd-background px-2 text-sm text-fd-foreground focus-visible:outline-2 focus-visible:outline-fd-primary";

/** The station finder: search, region and climate-zone filters, nearest station, cards. */
export function WeatherFinder({ lang, stations, checked }: { lang: Locale; stations: WeatherStation[]; checked: string }) {
  const l = t[lang];
  const [query, setQuery] = useState("");
  const [region, setRegion] = useState("");
  const [zone, setZone] = useState("");
  const [here, setHere] = useState<[number, number] | null>(null);
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState(false);
  const [canLocate, setCanLocate] = useState(false);
  const q = useDeferredValue(query);

  // Show "Near me" only where the browser and the page's Permissions-Policy allow geolocation.
  useEffect(() => {
    const doc = document as Document & {
      permissionsPolicy?: { allowsFeature(f: string): boolean };
      featurePolicy?: { allowsFeature(f: string): boolean };
    };
    const policy = doc.permissionsPolicy ?? doc.featurePolicy;
    setCanLocate("geolocation" in navigator && (policy ? policy.allowsFeature("geolocation") : true));
  }, []);

  const haystacks = useMemo(
    () =>
      new Map(
        stations.map((s) => [
          s.id,
          normalize([s.id, s.name.en, s.name.fa, s.country, s.country_name.en, s.country_name.fa, s.province?.en, s.province?.fa, s.station, s.wmo].join(" ")),
        ]),
      ),
    [stations],
  );
  const zones = useMemo(() => [...new Set(stations.map((s) => s.climate_zone?.[0]).filter(Boolean) as string[])].sort(), [stations]);
  const regions = REGIONS.filter((r) => stations.some((s) => s.region === r));

  const coords = parseCoords(q);
  const origin = coords ?? here;
  const words = coords ? [] : normalize(q).split(/\s+/).filter(Boolean);

  const shown = useMemo(() => {
    const list = stations
      .filter((s) => (!region || s.region === region) && (!zone || s.climate_zone?.[0] === zone))
      .filter((s) => words.every((w) => haystacks.get(s.id)!.includes(w)))
      .map((s) => ({ s, km: origin ? distance(origin, [s.lat, s.lon]) : null }));
    if (origin) list.sort((a, b) => a.km! - b.km!);
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stations, haystacks, region, zone, words.join(" "), origin?.[0], origin?.[1]]);

  const filtered = Boolean(query || region || zone || here);
  const locate = () => {
    if (!("geolocation" in navigator)) {
      setGeoError(true);
      return;
    }
    setLocating(true);
    setGeoError(false);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setHere([p.coords.latitude, p.coords.longitude]);
        setLocating(false);
      },
      () => {
        setGeoError(true);
        setLocating(false);
      },
      { maximumAge: 600000, timeout: 15000 },
    );
  };

  return (
    <section className="not-prose my-6" aria-label={l.searchLabel}>
      <div className="z-10 -mx-1 md:sticky md:top-[calc(var(--fd-docs-row-3,3.5rem)+0.5rem)] flex flex-col gap-2 rounded-xl border border-fd-border bg-fd-background/95 p-2.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-fd-background/80">
        <label className="relative flex items-center">
          <span className="sr-only">{l.searchLabel}</span>
          <Search aria-hidden className="pointer-events-none absolute start-3 size-4 text-fd-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={l.search}
            autoComplete="off"
            spellCheck={false}
            className="h-10 w-full rounded-md border border-fd-border bg-fd-card ps-9 pe-3 text-sm text-fd-foreground placeholder:text-fd-muted-foreground/80 focus-visible:outline-2 focus-visible:outline-fd-primary"
          />
        </label>
        <div className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap">
          <label className="flex min-w-0 flex-col gap-1 text-xs text-fd-muted-foreground sm:flex-row sm:items-center sm:gap-1.5">
            <span className="shrink-0">{l.region}</span>
            <select value={region} onChange={(e) => setRegion(e.target.value)} className={cn(selectClass, "w-full sm:w-auto")}>
              <option value="">{l.all}</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {l.regions[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-fd-muted-foreground sm:flex-row sm:items-center sm:gap-1.5">
            <span className="shrink-0">{l.zone}</span>
            <select value={zone} onChange={(e) => setZone(e.target.value)} className={cn(selectClass, "w-full sm:w-auto")}>
              <option value="">{l.all}</option>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {`${lang === "fa" ? num(lang, Number(z)) : z} · ${l.zones[Number(z)]}`}
                </option>
              ))}
            </select>
          </label>
          {canLocate ? (
            <button
              type="button"
              onClick={locate}
              aria-pressed={here != null}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-fd-primary",
                here ? "border-fd-primary/50 bg-[var(--brand-soft)] text-fd-primary" : "border-fd-border bg-fd-background hover:border-fd-primary/40 hover:text-fd-primary",
              )}
            >
              <LocateFixed aria-hidden className={cn("size-4", locating && "animate-pulse")} />
              {locating ? l.locating : l.near}
            </button>
          ) : null}
          {filtered ? (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setRegion("");
                setZone("");
                setHere(null);
                setGeoError(false);
              }}
              className="inline-flex h-9 items-center gap-1 rounded-md px-2 text-sm text-fd-muted-foreground hover:text-fd-foreground"
            >
              <X aria-hidden className="size-3.5" />
              {l.clear}
            </button>
          ) : null}
          <p role="status" className="justify-self-end text-xs tabular-nums text-fd-muted-foreground sm:ms-auto">
            {l.showing(shown.length, stations.length)}
          </p>
        </div>
        {geoError ? <p className="text-xs text-(--heat-color)">{l.noLocation}</p> : origin ? <p className="text-xs text-fd-muted-foreground">{l.nearNote}</p> : null}
      </div>

      {shown.length ? (
        <ul className="mt-4 grid gap-4 xl:grid-cols-2">
          {shown.map(({ s, km }) => (
            <StationCard key={s.id} s={s} lang={lang} l={l} km={km} />
          ))}
        </ul>
      ) : (
        <p className="mt-4 flex items-center gap-2 rounded-xl border border-dashed border-fd-border px-4 py-6 text-sm text-fd-muted-foreground">
          <FileArchive aria-hidden className="size-4 shrink-0" />
          {l.none}
        </p>
      )}
      <p className="mt-3 text-xs text-fd-muted-foreground">
        {l.checked} <bdi>{new Date(checked).toLocaleDateString(lang === "fa" ? "fa-IR" : "en-GB", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })}</bdi>
      </p>
    </section>
  );
}
