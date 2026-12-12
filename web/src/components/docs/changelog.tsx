import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ReactNode } from "react";
import type { Locale } from "@/lib/i18n";
import { repoUrl, testedOpenStudio } from "@/lib/shared";

/** The supported OpenStudio versions, from `shared.ts`, so every page says the same thing. */
export function TestedOpenStudio({ lang = "en" }: { lang?: Locale }) {
  return <>{testedOpenStudio[lang]}</>;
}

type Item = { text: string; children: Item[] };
type Section = { title: string; items: Item[] };
type Release = { version: string; date: string; sections: Section[] };

/** Reads `CHANGELOG.md` at the repository root, the one source of truth, when the site is built. */
function parse(markdown: string): Release[] {
  const releases: Release[] = [];
  let release: Release | undefined;
  let section: Section | undefined;
  let top: Item | undefined;
  let last: Item | undefined;
  for (const line of markdown.replace(/\r/g, "").split("\n")) {
    const head = /^## \[(\d+\.\d+\.\d+)\] - (\d{4}-\d{2}-\d{2})$/.exec(line);
    if (head) {
      release = { version: head[1], date: head[2], sections: [] };
      releases.push(release);
      section = undefined;
      continue;
    }
    if (!release) continue;
    const title = /^### (.+)$/.exec(line);
    if (title) {
      section = { title: title[1].trim(), items: [] };
      release.sections.push(section);
      continue;
    }
    if (!section) continue;
    const bullet = /^(\s*)- (.*)$/.exec(line);
    if (bullet) {
      const item: Item = { text: bullet[2], children: [] };
      if (bullet[1].length >= 2 && top) top.children.push(item);
      else {
        section.items.push(item);
        top = item;
      }
      last = item;
    } else if (/^\s+\S/.test(line) && last) {
      last.text += ` ${line.trim()}`;
    }
  }
  return releases;
}

/** `code`, [text](url) and (#12) pull-request numbers. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /`([^`]+)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\(#(\d+)((?:, #\d+)*)\)|\(#(\d+) to #(\d+)\)/g;
  let at = 0;
  let key = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    if (m[1] !== undefined) out.push(<code key={key++}>{m[1]}</code>);
    else if (m[2] !== undefined) out.push(<a key={key++} href={m[3]}>{m[2]}</a>);
    else if (m[4] !== undefined) {
      const nums = [m[4], ...(m[5] ? m[5].split(", #").filter(Boolean) : [])];
      out.push("(");
      nums.forEach((n, i) => {
        if (i) out.push(", ");
        out.push(<a key={`${key++}`} href={`${repoUrl}/pull/${n}`}>#{n}</a>);
      });
      out.push(")");
    } else out.push(m[0]);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/**
 * Every release of `CHANGELOG.md`, rendered when the site is built, so the page
 * can never fall behind the file. The log is written in English; the Persian
 * page shows it left to right.
 */
export function Changelog({ lang = "en" }: { lang?: Locale }) {
  const releases = parse(readFileSync(join(process.cwd(), "..", "CHANGELOG.md"), "utf8"));
  return (
    <div dir="ltr" lang="en" className={lang === "fa" ? "text-left" : undefined}>
      {releases.map((r) => (
        <section key={r.version}>
          <h2 id={`v${r.version.replaceAll(".", "-")}`}>
            {r.version} <span className="text-base font-normal text-fd-muted-foreground">{r.date}</span>
          </h2>
          {r.sections.map((s) => (
            <div key={s.title}>
              <h3>{s.title}</h3>
              <ul>
                {s.items.map((item, i) => (
                  <li key={i}>
                    {inline(item.text)}
                    {item.children.length ? (
                      <ul>
                        {item.children.map((c, j) => (
                          <li key={j}>{inline(c.text)}</li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
