// A static export writes each route's segment prefetch payloads as nested
// files, such as `docs/__next.!KGVuKQ/docs/$oc$slug/__PAGE__.txt`, while the
// router requests them by one dotted name:
// `docs/__next.!KGVuKQ.docs.$oc$slug.__PAGE__.txt`. A plain static host
// (Vercel without a framework preset, `serve`) answers those requests with
// 404 and the router falls back to a full payload. This writes the dotted
// copies next to the folders, so prefetching works on any static host.
import { copyFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const out = resolve(dirname(fileURLToPath(import.meta.url)), "..", "out");

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

let written = 0;

function flatten(root) {
  for (const name of readdirSync(root)) {
    const path = join(root, name);
    if (!statSync(path).isDirectory()) continue;
    if (name === "_next") continue;
    if (name.startsWith("__next.")) {
      for (const file of walk(path)) {
        const dotted = `${name}.${relative(path, file).split(sep).join(".")}`;
        copyFileSync(file, join(root, dotted));
        written += 1;
      }
    } else {
      flatten(path);
    }
  }
}

flatten(out);
console.log(`Wrote ${written} flat segment prefetch files`);
