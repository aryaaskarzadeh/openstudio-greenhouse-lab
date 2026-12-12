# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Explain an EnergyPlus eplusout.err file in plain English and Persian.

OpenStudio users find eplusout.err unreadable. This tool reads it and shows the
run status, the first Severe or Fatal message and the top warnings, each with a
plain explanation, a fix and links, taken from a curated rules file
(eplus_err_rules.json). It is a command line tool and not an OpenStudio
reporting measure because OpenStudio skips reporting measures when EnergyPlus
fails, which is exactly when the explanation is needed.

Examples:
  uv run explain.py path/to/run/eplusout.err
  uv run explain.py my-project-folder --lang fa
  uv run explain.py my-project-folder --lang both --top 10
  uv run explain.py run --json
  uv run explain.py run --all

PATH is an eplusout.err file, a run folder (eplusout.err or run/eplusout.err
inside) or an OpenStudio project folder (run/eplusout.err, or the newest
*/run/eplusout.err one level down).

Nothing is sent anywhere: the tool only reads the file and prints links.
Exit code: 0 completed without Severe errors, 1 Severe or Fatal errors or an
incomplete run, 2 usage or file errors.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.parse
from pathlib import Path

VERSION = "0.7.0"
RULES_JSON = None  # replaced with the rules text when the site is built
RULES_NAME = "eplus_err_rules.json"
MAX_BYTES = 200 * 1024 * 1024
MAX_GROUPS = 50000

LEVELS = ("warning", "severe", "fatal")

_RE_MSG = re.compile(
    r"^\s*(?P<rec>\*{5,}\s+)?\*\*\s*(?P<level>Warning|Severe|Fatal)\s*\*\*\s?(?P<text>.*)$"
)
_RE_CONT = re.compile(r"^\s*(?:\*{5,}\s+)?\*\*\s*~~~\s*\*\*\s?(?P<text>.*)$")
_RE_RECURRING = re.compile(r"following recurring error messages occurred", re.I)
_RE_TIMES = re.compile(r"This error occurred\s+(\d+)\s+total times", re.I)
_RE_DONE = re.compile(
    r"EnergyPlus Completed Successfully--\s*(\d+)\s+Warning;\s*(\d+)\s+Severe", re.I)
_RE_TERM = re.compile(
    r"EnergyPlus Terminated--.*?(\d+)\s+Warning;\s*(\d+)\s+Severe", re.I)
_RE_WARMUP = re.compile(r"During Warmup:\s*(\d+)\s+Warning;\s*(\d+)\s+Severe", re.I)
_RE_SIZING = re.compile(r"During Sizing:\s*(\d+)\s+Warning;\s*(\d+)\s+Severe", re.I)
_RE_UNUSED = re.compile(r"There are\s+(\d+)\s+unused schedules", re.I)
_RE_VERSION = re.compile(r"^Program Version,\s*EnergyPlus,\s*Version\s+([^,\s]+)", re.I)

_RE_QUOTED = re.compile(r'"[^"]*"')
_RE_EQ_VALUE = re.compile(r"=\s*\S+")
_RE_NUMBER = re.compile(r"[-+]?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?")

GENERIC = {
    "title": {"en": "Message without a rule yet", "fa": "پیامی که هنوز قاعده‌ای برایش نیست"},
    "explain": {
        "en": "No rule yet for this message. It is shown exactly as EnergyPlus wrote it.",
        "fa": "هنوز قاعده‌ای برای این پیام نوشته نشده است. پیام همان‌طور که EnergyPlus نوشته نمایش داده می‌شود.",
    },
    "fix": {
        "en": "Read the message and the lines around it, then search the link below or ask on Unmet Hours with the full text.",
        "fa": "پیام و خط‌های اطراف آن را بخوانید، سپس پیوند جست‌وجوی زیر را باز کنید یا متن کامل را در Unmet Hours بپرسید.",
    },
}

LABELS = {
    "en": {
        "status": "Status", "warnings": "Warnings", "severe": "Severe", "fatal": "Fatal",
        "completed": "completed", "fatal_status": "stopped by a fatal error",
        "incomplete": "incomplete (no end line: crashed, killed or still running)",
        "first": "First problem", "none": "No Severe or Fatal messages.",
        "top": "Top warnings", "no_warn": "No warnings.", "why": "Why", "fix": "Fix",
        "links": "Links", "times": "times", "once": "once", "line": "line", "benign": "usually harmless",
        "hint": "Benign warnings (usually harmless) are listed after the others.",
        "fatal_is": "Final fatal error", "other": "Other Severe and Fatal messages",
        "unused": "Unused schedules", "warmup": "Warmup", "sizing": "Sizing",
        "version": "EnergyPlus", "all_hint": "Use --all to list every distinct message.",
        "search": "Search",
    },
    "fa": {
        "status": "وضعیت", "warnings": "هشدارها", "severe": "خطای شدید", "fatal": "خطای مهلک",
        "completed": "با موفقیت کامل شد", "fatal_status": "با خطای مهلک متوقف شد",
        "incomplete": "ناتمام (خط پایانی نیست: خراب شده، بسته شده یا هنوز در حال اجراست)",
        "first": "نخستین مشکل", "none": "پیام Severe یا Fatal وجود ندارد.",
        "top": "مهم‌ترین هشدارها", "no_warn": "هشداری وجود ندارد.", "why": "چرا", "fix": "راه‌حل",
        "links": "پیوندها", "times": "بار", "once": "یک بار", "line": "خط", "benign": "معمولاً بی‌ضرر",
        "hint": "هشدارهایی که معمولاً بی‌ضررند در انتهای فهرست آمده‌اند.",
        "fatal_is": "خطای مهلک پایانی", "other": "دیگر پیام‌های Severe و Fatal",
        "unused": "برنامه‌های زمانی استفاده‌نشده", "warmup": "گرم‌کردن", "sizing": "اندازه‌گذاری",
        "version": "EnergyPlus", "all_hint": "برای دیدن همهٔ پیام‌های متمایز از --all استفاده کنید.",
        "search": "جست‌وجو",
    },
}


class ErrExplainError(Exception):
    """A usage or file problem; the CLI turns it into exit code 2."""


# ---------------------------------------------------------------- rules

_RULES_CACHE: dict = {}


def _compile_rules(data: dict) -> dict:
    rules = []
    for r in data.get("rules", []):
        rules.append({
            "id": r["id"],
            "levels": frozenset(r.get("levels", [])),
            "regex": re.compile(r["pattern"], re.IGNORECASE),
            "benign": bool(r.get("benign", False)),
            "title": r.get("title", {}),
            "explain": r.get("explain", {}),
            "fix": r.get("fix", {}),
            "links": list(r.get("links", [])),
        })
    return {"rules": rules, "search": data.get("search", ""), "docs": data.get("docs", "")}


def load_rules(text: str | None = None) -> dict:
    """Compiled rules. `text` overrides RULES_JSON; with both None the JSON file
    next to this script is used. Compiled once per distinct source."""
    if text is None:
        text = RULES_JSON
    if text is None:
        path = Path(__file__).resolve().with_name(RULES_NAME)
        try:
            text = path.read_text(encoding="utf-8")
        except OSError as exc:
            raise ErrExplainError(f"cannot read the rules file {path}: {exc}")
    cached = _RULES_CACHE.get("src")
    if cached is not None and cached[0] == text:
        return cached[1]
    try:
        compiled = _compile_rules(json.loads(text))
    except (ValueError, KeyError, re.error) as exc:
        raise ErrExplainError(f"the rules file is invalid: {exc}")
    _RULES_CACHE["src"] = (text, compiled)
    return compiled


# ---------------------------------------------------------------- text helpers

def normalise(line: str) -> str:
    """Group key of a message's first line: quoted strings, =VALUE and numbers
    replaced by placeholders."""
    s = _RE_QUOTED.sub('"<X>"', line)
    s = _RE_EQ_VALUE.sub("=<X>", s)
    s = _RE_NUMBER.sub("<N>", s)
    return re.sub(r"\s+", " ", s).strip()


def search_query(line: str, limit: int = 80) -> str:
    """First line without names and numbers, for a search link."""
    s = normalise(line)
    s = s.replace('"<X>"', " ").replace("=<X>", " ").replace("<N>", " ")
    s = re.sub(r"\s+", " ", s).strip(" -:;,.")
    if len(s) > limit:
        s = s[:limit].rsplit(" ", 1)[0]
    return s


def search_url(rules: dict, line: str) -> str:
    base = rules.get("search") or ""
    return base + urllib.parse.quote(search_query(line), safe="")


# ---------------------------------------------------------------- parser

class Parsed:
    def __init__(self):
        self.version = None
        self.groups: dict = {}          # (level, key) -> group dict
        self.first_problem = None       # group dict (same object as in groups)
        self.first_fatal = None
        self.parsed_counts = {"warning": 0, "severe": 0, "fatal": 0}
        self.end = None                 # {"kind": completed|fatal, "warning": n, "severe": n}
        self.warmup = None
        self.sizing = None
        self.unused_schedules = None
        self.dropped = 0


def _match_rule(rules: dict, level: str, text: str):
    for r in rules["rules"]:
        if level in r["levels"] and r["regex"].search(text):
            return r
    return None


def parse_lines(lines, rules: dict | None = None) -> Parsed:
    """Parse an iterable of err-file lines (streamed, groups only are kept)."""
    rules = rules or load_rules()
    p = Parsed()
    cur = None
    in_recurring = False
    first_line = True

    def flush():
        nonlocal cur
        c = cur
        cur = None
        if c is None:
            return
        text = "\n".join([c["first"]] + c["cont"]).strip()
        count = c["count"] if c["recurring"] else 1
        count = max(count, 1)
        p.parsed_counts[c["level"]] += count
        key = (c["level"], normalise(c["first"]))
        g = p.groups.get(key)
        if g is None:
            g = {"level": c["level"], "line": c["line"], "text": text, "count": 0,
                 "rule": _match_rule(rules, c["level"], text), "first": c["first"]}
            if len(p.groups) < MAX_GROUPS:
                p.groups[key] = g
            else:
                p.dropped += 1
        g["count"] += count
        if c["level"] in ("severe", "fatal") and p.first_problem is None:
            p.first_problem = g
        if c["level"] == "fatal" and p.first_fatal is None:
            p.first_fatal = g

    for n, raw in enumerate(lines, 1):
        line = raw.rstrip("\r\n")
        if first_line:
            first_line = False
            m = _RE_VERSION.match(line)
            if m:
                p.version = m.group(1)
                continue
        m = _RE_MSG.match(line)
        if m:
            flush()
            cur = {"level": m.group("level").lower(), "line": n,
                   "first": m.group("text").strip(), "cont": [],
                   "recurring": bool(m.group("rec")) and in_recurring,
                   "count": 1, "stats": False}
            continue
        m = _RE_CONT.match(line)
        if m and cur is not None:
            t = m.group("text").rstrip()
            tm = _RE_TIMES.search(t)
            if tm:
                cur["count"] = int(tm.group(1))
                cur["stats"] = True
            elif not cur["stats"]:
                cur["cont"].append(t.strip())
            continue
        flush()
        if _RE_RECURRING.search(line):
            in_recurring = True
            continue
        m = _RE_DONE.search(line)
        if m:
            p.end = {"kind": "completed", "warning": int(m.group(1)), "severe": int(m.group(2))}
            continue
        m = _RE_TERM.search(line)
        if m:
            p.end = {"kind": "fatal", "warning": int(m.group(1)), "severe": int(m.group(2))}
            continue
        m = _RE_WARMUP.search(line)
        if m:
            p.warmup = {"warning": int(m.group(1)), "severe": int(m.group(2))}
            continue
        m = _RE_SIZING.search(line)
        if m:
            p.sizing = {"warning": int(m.group(1)), "severe": int(m.group(2))}
            continue
        m = _RE_UNUSED.search(line)
        if m:
            p.unused_schedules = int(m.group(1))
    flush()
    return p


def parse_text(text: str, rules: dict | None = None) -> Parsed:
    return parse_lines(text.splitlines(), rules)


# ---------------------------------------------------------------- files

def resolve_path(path) -> Path:
    p = Path(path)
    if p.is_file():
        return p
    if p.is_dir():
        for cand in (p / "eplusout.err", p / "run" / "eplusout.err"):
            if cand.is_file():
                return cand
        found = [c for c in p.glob("*/run/eplusout.err") if c.is_file()]
        if found:
            return max(found, key=lambda c: c.stat().st_mtime)
        raise ErrExplainError(
            f"no eplusout.err found in {p} (looked for eplusout.err, run/eplusout.err "
            "and */run/eplusout.err)")
    raise ErrExplainError(f"{p} does not exist")


def _read_file(path: Path, rules: dict) -> Parsed:
    try:
        size = path.stat().st_size
    except OSError as exc:
        raise ErrExplainError(f"cannot read {path}: {exc}")
    if size > MAX_BYTES:
        raise ErrExplainError(
            f"{path} is {size // (1024 * 1024)} MB; files over 200 MB are refused")
    try:
        with open(path, "r", encoding="utf-8", errors="replace", newline=None) as fh:
            return parse_lines(fh, rules)
    except OSError as exc:
        raise ErrExplainError(f"cannot read {path}: {exc}")


# ---------------------------------------------------------------- result

def _entry(g: dict, rules: dict) -> dict:
    r = g["rule"]
    if r is not None:
        title, why, fix = r["title"], r["explain"], r["fix"]
        links = list(r["links"])
        rid, benign = r["id"], r["benign"]
    else:
        title, why, fix = GENERIC["title"], GENERIC["explain"], GENERIC["fix"]
        links = [{"title": "Search Unmet Hours for this message",
                  "url": search_url(rules, g["first"])}]
        if rules.get("docs"):
            links.append({"title": "EnergyPlus documentation", "url": rules["docs"]})
        rid, benign = None, False
    return {
        "level": g["level"], "line": g["line"], "text": g["text"], "count": g["count"],
        "rule": rid, "benign": benign,
        "title": dict(title), "explain": dict(why), "fix": dict(fix), "links": links,
    }


def _warning_order(g: dict):
    r = g["rule"]
    tier = 2 if (r is not None and r["benign"]) else (1 if r is None else 0)
    return (tier, -g["count"], g["line"])


def explain(source, top: int | None = 5, rules: dict | None = None) -> dict:
    """Explain an err file. `source` is a path (file, run folder or project
    folder) or the err text itself. `top` limits top_warnings (None = all)."""
    rules = rules or load_rules()
    if isinstance(source, str) and "\n" in source:
        p = parse_text(source, rules)
    elif isinstance(source, str) and not Path(source).exists() and "**" in source:
        p = parse_text(source, rules)
    else:
        p = _read_file(resolve_path(source), rules)

    groups = list(p.groups.values())
    status = {"completed": "completed", "fatal": "fatal"}.get(p.end["kind"] if p.end else "", "incomplete")
    summary = None
    if p.end:
        summary = {"warning": p.end["warning"], "severe": p.end["severe"]}
    counts = {
        "warning": summary["warning"] if summary else p.parsed_counts["warning"],
        "severe": summary["severe"] if summary else p.parsed_counts["severe"],
        "fatal": p.parsed_counts["fatal"],
    }

    warnings = sorted((g for g in groups if g["level"] == "warning"), key=_warning_order)
    if top is not None:
        warnings = warnings[:max(top, 0)]
    others = [g for g in groups if g["level"] != "warning" and g is not p.first_problem]
    others.sort(key=lambda g: g["line"])

    by_rule: dict = {}
    for g in groups:
        if g["level"] in ("severe", "fatal"):
            k = g["rule"]["id"] if g["rule"] else "unmatched"
            by_rule[k] = by_rule.get(k, 0) + g["count"]

    return {
        "version": p.version,
        "status": status,
        "counts": counts,
        "summary_counts": summary,
        "warmup_counts": p.warmup,
        "sizing_counts": p.sizing,
        "first_problem": _entry(p.first_problem, rules) if p.first_problem else None,
        "fatal": _entry(p.first_fatal, rules) if p.first_fatal else None,
        "top_warnings": [_entry(g, rules) for g in warnings],
        "other_problems": [_entry(g, rules) for g in others],
        "severe_count_by_rule": by_rule,
        "unused_schedules": p.unused_schedules,
        "groups_dropped": p.dropped,
    }


def exit_code(result: dict) -> int:
    if result["status"] != "completed":
        return 1
    c = result["counts"]
    return 1 if (c["severe"] or c["fatal"]) else 0


# ---------------------------------------------------------------- text output

def _langs(lang: str):
    return ("en", "fa") if lang == "both" else (lang,)


def _block(e: dict, langs, L, indent: str, links_max: int, out: list):
    for lg in langs:
        lab = LABELS[lg]
        out.append(f"{indent}{e['title'][lg]}" + (f"  ({lab['benign']})" if e["benign"] else ""))
        out.append(f"{indent}{lab['why']}: {e['explain'][lg]}")
        out.append(f"{indent}{lab['fix']}: {e['fix'][lg]}")
    if e["links"]:
        out.append(f"{indent}{L['links']}:")
        for ln in e["links"][:links_max]:
            out.append(f"{indent}  - {ln['title']}: {ln['url']}")


def _raw(e: dict, indent: str, out: list):
    for t in e["text"].split("\n"):
        out.append(f"{indent}{t}")


def format_text(result: dict, lang: str = "en", show_all: bool = False) -> str:
    langs = _langs(lang)
    L = LABELS["fa" if lang == "fa" else "en"]
    out: list = []
    c = result["counts"]
    status_text = {"completed": L["completed"], "fatal": L["fatal_status"],
                   "incomplete": L["incomplete"]}[result["status"]]
    out.append(f"{L['version']} {result['version'] or '?'} | {L['status']}: {status_text}")
    out.append(f"{L['warnings']}: {c['warning']}  {L['severe']}: {c['severe']}  {L['fatal']}: {c['fatal']}")
    extra = []
    for key, name in (("warmup_counts", "warmup"), ("sizing_counts", "sizing")):
        v = result[key]
        if v:
            extra.append(f"{L[name]}: {v['warning']} / {v['severe']}")
    if result["unused_schedules"] is not None:
        extra.append(f"{L['unused']}: {result['unused_schedules']}")
    if extra:
        out.append("  ".join(extra))
    out.append("")

    out.append(f"== {L['first']} ==")
    fp = result["first_problem"]
    if fp is None:
        out.append(L["none"])
        if result["status"] == "incomplete":
            out.append(L["incomplete"])
    else:
        lvl = fp["level"].capitalize()
        times = f" x{fp['count']}" if fp["count"] > 1 else ""
        out.append(f"[{lvl}] {L['line']} {fp['line']}{times}")
        _raw(fp, "  | ", out)
        _block(fp, langs, L, "  ", 4, out)
        fa = result["fatal"]
        if fa is not None and fa["line"] != fp["line"]:
            t = fa["title"]["fa" if lang == "fa" else "en"]
            out.append(f"{L['fatal_is']}: {L['line']} {fa['line']}: {t}")
    out.append("")

    out.append(f"== {L['top']} ==")
    if not result["top_warnings"]:
        out.append(L["no_warn"])
    for i, e in enumerate(result["top_warnings"], 1):
        seen = L['once'] if e['count'] == 1 else f"{e['count']} {L['times']}"
        out.append(f"{i}. [{seen}] {L['line']} {e['line']}")
        _raw(e, "   | ", out)
        _block(e, langs, L, "   ", 2, out)
    out.append("")

    if show_all and result["other_problems"]:
        out.append(f"== {L['other']} ==")
        for e in result["other_problems"]:
            t = e["title"]["fa" if lang == "fa" else "en"]
            out.append(f"[{e['level'].capitalize()}] {L['line']} {e['line']} x{e['count']} "
                       f"({e['rule'] or '-'}): {t}")
            _raw(e, "   | ", out)
        out.append("")
    out.append(L["hint"])
    if not show_all:
        out.append(L["all_hint"])
    return "\n".join(out)


# ---------------------------------------------------------------- CLI

def _stdout_utf8():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError, OSError):
            pass


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="explain.py",
        description="Explain an EnergyPlus eplusout.err file in plain English and Persian.")
    ap.add_argument("path", help="eplusout.err, a run folder or an OpenStudio project folder")
    ap.add_argument("--lang", choices=("en", "fa", "both"), default="en")
    ap.add_argument("--json", action="store_true", help="print the result as JSON")
    ap.add_argument("--top", type=int, default=5, help="how many top warnings to show (default 5)")
    ap.add_argument("--all", action="store_true", help="list every distinct message group")
    ap.add_argument("--version", action="version", version=f"%(prog)s {VERSION}")
    return ap


def main(argv=None) -> int:
    _stdout_utf8()
    try:
        args = build_parser().parse_args(argv)
    except SystemExit as exc:
        return 0 if exc.code in (0, None) else 2
    if args.top < 0:
        print("error: --top must be 0 or more", file=sys.stderr)
        return 2
    try:
        result = explain(args.path, top=None if args.all else args.top)
    except ErrExplainError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(format_text(result, args.lang, args.all))
    return exit_code(result)


if __name__ == "__main__":
    sys.exit(main())
