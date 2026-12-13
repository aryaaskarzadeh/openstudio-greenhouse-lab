/**
 * Facts about the project that pages, metadata and agents read. As in
 * dimah-s3's `src/lib/shared.ts`, this file is the one place to change them.
 */

export const appName = "Greenhouse Lab";

/** Version of the measures and installer (`pyproject.toml`). */
export const packageVersion = "0.7.1";

/**
 * The OpenStudio versions Greenhouse Lab is tested with: the Ruby measure tests
 * run on SDK 3.10 and 3.11 (`.github/workflows/tests.yml`), which ship in
 * OpenStudio Application 1.10 to 1.12. State it with this constant.
 * The Persian text isolates the numbers so they keep their order in RTL.
 */
export const testedOpenStudio = {
  en: "OpenStudio Application 1.10–1.12 (SDK 3.10–3.11)",
  fa: "OpenStudio Application ⁦۱٫۱۰ تا ۱٫۱۲⁩ (SDK ⁦۳٫۱۰ تا ۳٫۱۱⁩)",
} as const;

export const gitConfig = {
  user: "aryaaskarzadeh",
  repo: "openstudio-greenhouse-lab",
  branch: "main",
} as const;

export const repoUrl = `https://github.com/${gitConfig.user}/${gitConfig.repo}`;
export const issuesUrl = `${repoUrl}/issues`;
export const releasesUrl = `${repoUrl}/releases`;
export const changelogUrl = `${repoUrl}/blob/${gitConfig.branch}/CHANGELOG.md`;
export const unmetHoursUrl = "https://unmethours.com/";
export const windowsBundleUrl = `${repoUrl}/releases/latest/download/OpenStudio-Greenhouse-Lab-Windows-x64.zip`;
export const sourceZipUrl = `${repoUrl}/archive/refs/heads/${gitConfig.branch}.zip`;

/** A file of the repository on GitHub, to view or edit. */
export function githubContentUrl(path: string, mode: "view" | "edit") {
  const action = mode === "edit" ? "edit" : "blob";
  return `${repoUrl}/${action}/${gitConfig.branch}/web/content/${path}`;
}

export const author = {
  name: { en: "Arya Askarzadeh", fa: "آریا عسکرزاده" },
  /** After the GitHub profile, in the studio's voice. */
  bio: {
    en: "Co-founder & CEO, Nothing · Askarzadeh Architecture Studio. We build software for architects.",
    fa: "هم‌بنیان‌گذار و مدیرعامل Nothing · استودیو معماری عسکرزاده. برای معماران نرم‌افزار می‌سازیم.",
  },
  location: { en: "Shiraz, Iran", fa: "شیراز، ایران" },
  image: "/author.png",
  url: "https://aryaaskarzadeh.com",
  github: "https://github.com/aryaaskarzadeh",
  x: "https://x.com/arya_askarzadeh",
} as const;

/** Co-creator: dimah, whose dimah-s3 docs app and starter this site builds on. */
export const coAuthor = {
  // A brand name: Latin in both languages, like Greenhouse Lab and OpenStudio.
  name: { en: "Dimah", fa: "Dimah" },
  url: "https://dimah.dev",
  github: "https://github.com/dimah-kz",
} as const;

export const DEFAULT_SITE_ORIGIN = "https://greenhouselab.dev";

/**
 * The deployed HTTPS origin. `GREENHOUSE_LAB_SITE_URL` moves the install
 * command and absolute links to another domain, as for `build_site.py`.
 */
export function siteOrigin(): string {
  const origin = (process.env.GREENHOUSE_LAB_SITE_URL ?? DEFAULT_SITE_ORIGIN)
    .trim()
    .replace(/\/+$/, "");
  if (!/^https:\/\/[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(origin)) {
    throw new Error(
      "GREENHOUSE_LAB_SITE_URL must be an HTTPS origin such as https://lab.example.org",
    );
  }
  return origin;
}

export function installCommand(): string {
  return `uv run ${siteOrigin()}/install.py`;
}

export const docsRoute = "/docs";
