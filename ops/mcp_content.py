"""THE WHOLE DOMAIN, READABLE BY AN AGENT — the written half of the MCP (ops/mcp_api.py; the operator, 2026-12-14: "is the
content of the whole domain accessible through the mcp? it should be"). The chain tools answered every number, but not
one word of what NADO says about itself: the nadochain.com pages, every app's page, and the docs. An agent asked "how
does collecting work" or "what is the Land game" had to be told a URL, which is the failure CLAUDE.md rule 9 names.

WHAT IS IN IT, AND WHY ONLY THAT: the pages this domain serves and the docs the public repository already publishes —
  site  website/*.html              -> https://nadochain.com/<page>   (the copy nginx serves, website-is-a-manual-copy)
  app   static/*.html               -> the app's own subdomain, else https://get.nadochain.com/static/<page>
  doc   doc/**/*.md, doc/*.txt      -> https://github.com/hclivess/nado/blob/main/doc/<path>
The list is built from those three folders and a page is fetched only BY ITS ID FROM THE LIST, so no argument can name a
path outside them (no `..`, no private/, no keys) and no tool reads the network. An app page is mostly a script; its text
is what the page shows before the script runs — headings, labels and the English default of every data-i18n string.
"""
import html.parser
import os
import re
import time

GITHUB_DOC = "https://github.com/hclivess/nado/blob/main/"
PAGE_CHARS = 50_000                  # one read answers at most this much; `offset` continues (under mcp_api.MAX_TEXT)
_SKIP = {"script", "style", "svg", "noscript", "template", "canvas"}
_BLOCK = {"p", "div", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "header", "footer", "br", "table",
          "details", "summary", "dt", "dd", "label", "option", "button", "pre", "blockquote", "main", "nav", "aside"}


class _Text(html.parser.HTMLParser):
    """Readable text of a page: title, meta description, and what it shows, a line per block, scripts dropped."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out, self.title, self.desc, self._skip, self._in_title = [], "", "", 0, False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in _SKIP:
            self._skip += 1
        elif tag == "title":
            self._in_title = True
        elif tag == "meta" and (a.get("name") or a.get("property") or "").lower() in ("description", "og:description") and not self.desc:
            self.desc = (a.get("content") or "").strip()
        elif tag in _BLOCK:
            self.out.append("\n")
        if tag in ("input", "textarea") and a.get("placeholder") and not self._skip:
            self.out.append(" [" + a["placeholder"] + "] ")
        if tag == "img" and a.get("alt") and not self._skip:
            self.out.append(" " + a["alt"] + " ")

    def handle_endtag(self, tag):
        if tag in _SKIP:
            self._skip = max(0, self._skip - 1)
        elif tag == "title":
            self._in_title = False
        elif tag in _BLOCK:
            self.out.append("\n")

    def handle_data(self, data):
        if self._in_title:
            self.title += data
        elif not self._skip:
            self.out.append(data)


def html_text(src):
    """(title, description, text) of an HTML page."""
    p = _Text()
    p.feed(src)
    lines = [re.sub(r"[ \t\r\f\v\xa0]+", " ", ln).strip() for ln in "".join(p.out).split("\n")]
    text = "\n".join(ln for ln in lines if ln)
    return p.title.strip(), p.desc, text


def _md_title(src, fallback):
    m = re.search(r"^#\s+(.+)$", src, re.M)
    return (m.group(1).strip() if m else fallback)[:160]


def _app_hosts(apps):
    """static/<page>.html -> its public address, from the MCP's own app list (one list, never a second copy)."""
    out = {"interface": "https://get.nadochain.com/"}
    for _name, url, js, _what in apps:
        if js:
            out[js] = url + "/"
    return out


def build_index(root, apps):
    """Every readable page: [{id, kind, url, title, description, text}], sorted by id. Pure over the three folders."""
    pages, hosts = [], _app_hosts(apps)

    def read(p):
        try:
            with open(p, encoding="utf-8", errors="replace") as f:
                return f.read()
        except OSError:
            return None
    site = os.path.join(root, "website")
    for fn in sorted(os.listdir(site)) if os.path.isdir(site) else []:
        if fn.endswith(".html") and (src := read(os.path.join(site, fn))) is not None:
            t, d, x = html_text(src)
            stem = fn[:-5]
            pages.append({"id": "site/" + stem, "kind": "site", "url": "https://nadochain.com/" + ("" if stem == "index" else stem),
                          "title": t or stem, "description": d, "text": x})
    st = os.path.join(root, "static")
    for fn in sorted(os.listdir(st)) if os.path.isdir(st) else []:
        if fn.endswith(".html") and (src := read(os.path.join(st, fn))) is not None:
            t, d, x = html_text(src)
            stem = fn[:-5]
            pages.append({"id": "app/" + stem, "kind": "app", "url": hosts.get(stem, "https://get.nadochain.com/static/" + fn),
                          "title": t or stem, "description": d, "text": x})
    docs = os.path.join(root, "doc")
    for dp, dns, fns in os.walk(docs):
        dns.sort()
        for fn in sorted(fns):
            if not fn.endswith((".md", ".txt")):
                continue
            rel = os.path.relpath(os.path.join(dp, fn), root).replace(os.sep, "/")
            src = read(os.path.join(dp, fn))
            if src is None:
                continue
            stem = rel[len("doc/"):].rsplit(".", 1)[0]
            pages.append({"id": "doc/" + stem, "kind": "doc", "url": GITHUB_DOC + rel, "title": _md_title(src, stem),
                          "description": "", "text": src})
    pages.sort(key=lambda p: (("site", "app", "doc").index(p["kind"]), p["id"]))
    return pages


_cache = {"at": 0.0, "key": None, "pages": []}


def index(root, apps, ttl=300):
    """The index, rebuilt at most every `ttl` seconds (an update changes the files under a running node)."""
    if _cache["key"] != root or time.time() - _cache["at"] > ttl:
        _cache.update(at=time.time(), key=root, pages=build_index(root, apps))
    return _cache["pages"]


def pages(pages_, kind=None):
    rows = [{"id": p["id"], "kind": p["kind"], "url": p["url"], "title": p["title"], "chars": len(p["text"]),
             **({"description": p["description"]} if p["description"] else {})}
            for p in pages_ if not kind or kind == "all" or p["kind"] == kind]
    return {"pages": rows, "count": len(rows), "read": "nado_read with a page's id (or its url)", "search": "nado_search_content"}


def _find(pages_, ref):
    ref = str(ref or "").strip()
    for p in pages_:
        if ref in (p["id"], p["url"], p["url"].rstrip("/")):
            return p
    raise ValueError(f"no page '{ref}' — nado_pages lists every id")


def read(pages_, ref, offset=0):
    p = _find(pages_, ref)
    try:
        offset = max(0, int(offset or 0))
    except (TypeError, ValueError):
        offset = 0
    chunk = p["text"][offset:offset + PAGE_CHARS]
    end = offset + len(chunk)
    return {"id": p["id"], "url": p["url"], "title": p["title"], **({"description": p["description"]} if p["description"] else {}),
            "offset": offset, "chars": len(p["text"]), "text": chunk, **({"next_offset": end} if end < len(p["text"]) else {})}


def search(pages_, query, kind=None, limit=20):
    """Pages containing every word of `query` (case-folded), most mentions first, each with up to three snippets."""
    words = [w for w in re.findall(r"\w+", str(query or "").casefold()) if len(w) > 1][:8]
    if not words:
        raise ValueError("'query' needs a word to look for")
    hits = []
    for p in pages_:
        if kind and kind != "all" and p["kind"] != kind:
            continue
        low = (p["title"] + "\n" + p["text"]).casefold()
        if not all(w in low for w in words):
            continue
        score = sum(low.count(w) for w in words) + 25 * sum(w in p["title"].casefold() for w in words)
        snips, text_low = [], p["text"].casefold()
        for m in re.finditer(re.escape(words[0]), text_low):
            a = max(0, m.start() - 120)
            s = re.sub(r"\s+", " ", p["text"][a:m.end() + 160]).strip()
            snips.append(("…" if a else "") + s + "…")
            if len(snips) == 3:
                break
        hits.append((score, {"id": p["id"], "url": p["url"], "title": p["title"], "snippets": snips}))
    hits.sort(key=lambda h: -h[0])
    return {"query": query, "matches": [h for _s, h in hits[:max(1, min(50, int(limit or 20)))]], "total": len(hits)}
