// Copies the files that `build_site.py` generates into `public/`, so the
// static export serves them beside the pages: the measures installer and its
// checksum, the native ZIP, Studio-01.osm, the offline reports, the CSV
// viewer, and the Markdown and text guides for agents.
//
// The old landing and guide pages are left out: the Next.js app replaces
// them, and `../vercel.json` redirects their URLs.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const web = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(web, "..");
const dist = join(root, "site-dist");
const target = join(web, "public");

/** Pages and scripts of the previous static site that this app replaces. */
const replaced = new Set(["index.html", "guide.html", "guide.js"]);

if (!existsSync(join(dist, "install.py"))) {
  // Local `pnpm dev` or `pnpm build` without a prior `python build_site.py`.
  const python = process.platform === "win32" ? "python" : "python3";
  console.log(`site-dist is missing: running ${python} build_site.py`);
  execFileSync(python, ["build_site.py"], { cwd: root, stdio: "inherit" });
}

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });

let copied = 0;
for (const name of readdirSync(dist)) {
  if (replaced.has(name)) continue;
  cpSync(join(dist, name), join(target, name), { recursive: true });
  copied += 1;
}

// Images kept with the app, such as the OpenStudio screenshots of the tutorial.
cpSync(join(web, "static"), target, { recursive: true });

// The world comparison (tools/world/run_world.py): one JSON file per city.
cpSync(join(web, "data", "world"), join(target, "world"), { recursive: true });

console.log(`Copied ${copied} generated files from site-dist, and the world data, into public/`);
