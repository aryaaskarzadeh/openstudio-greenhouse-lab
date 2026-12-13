"""Links to in-page anchors in web/content/docs must resolve to a heading id."""
import re
import unittest
from pathlib import Path

DOCS = Path(__file__).resolve().parents[1]/'web'/'content'/'docs'
HEADING = re.compile(r'^(#{1,6})\s+(.*?)\s*$', re.M)
EXPLICIT = re.compile(r'\s*\[#([A-Za-z0-9_-]+)\]\s*$')
LINK = re.compile(r'\]\((/(?:fa/)?docs[^)#\s]*|)#([^)\s]+)\)')
HTML_ID = re.compile(r'\b(?:id|name)="([^"]+)"')


def slug(text):
    text = re.sub(r'[`*_]|\[([^\]]*)\]\([^)]*\)', lambda m: m.group(1) or '', text).lower()
    text = re.sub(r'[^\w\s-]', '', text, flags=re.A)
    return re.sub(r'\s', '-', text.strip())


def anchors(path):
    """Return (ids, ascii_slugs_known). Non-ASCII headings without [#id] yield no id."""
    ids = set()
    body = re.sub(r'^```.*?^```', '', path.read_text(encoding='utf-8'), flags=re.M | re.S)
    for _, text in HEADING.findall(body):
        m = EXPLICIT.search(text)
        if m:
            ids.add(m.group(1))
        elif text.isascii():
            ids.add(slug(text))
    ids.update(HTML_ID.findall(body))
    return ids, body


def target_file(src, url):
    if not url:
        return src
    m = re.match(r'/(fa/)?docs/?(.*)$', url)
    if not m:
        return None
    rest = m.group(2).strip('/') or 'index'
    suffix = '.fa.mdx' if m.group(1) else '.mdx'
    for cand in (DOCS/(rest+suffix), DOCS/rest/('index'+suffix)):
        if cand.exists():
            return cand
    return None


class DocAnchors(unittest.TestCase):
    def test_anchor_links_resolve(self):
        problems = []
        for src in sorted(DOCS.rglob('*.mdx')):
            _, body = anchors(src)
            for url, anchor in LINK.findall(body):
                if re.fullmatch(r'\d+', anchor) and not url:
                    continue
                dest = target_file(src, url)
                if dest is None:
                    continue
                if anchor not in anchors(dest)[0]:
                    problems.append(f'{src.relative_to(DOCS)} -> {url}#{anchor}')
        self.assertEqual(problems, [], 'missing anchors:\n' + '\n'.join(problems))


if __name__ == '__main__':
    unittest.main()
