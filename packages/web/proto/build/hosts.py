"""Which brands the prototype is built from: every host in data/ that has finished Stage 3 (eras.json) and the history file
(brand-history.json). Nothing is listed by hand, so a brand you run appears on the next build.
BL_HOSTS=a.com,b.com limits the build to those hosts (for a quick rebuild or a test)."""
import os, shutil


def hosts(root):
    want = [h.strip() for h in os.environ.get("BL_HOSTS", "").split(",") if h.strip()]
    found = []
    for h in sorted(os.listdir(root)) if os.path.isdir(root) else []:
        d = os.path.join(root, h)
        if h.startswith(".") or "." not in h or not os.path.isdir(d): continue  # skips eval/, .lock and other non-host entries
        if not (os.path.exists(os.path.join(d, "eras.json")) and os.path.exists(os.path.join(d, "brand-history.json"))): continue
        if want and h not in want: continue
        found.append(h)
    return found


def _copy_if_newer(src, dst):
    """copytree's copy function: skip a file already copied (same size, not older), so a rebuild copies only what changed."""
    try:
        s, d = os.stat(src), os.stat(dst)
        if s.st_size == d.st_size and d.st_mtime >= s.st_mtime: return dst
    except FileNotFoundError: pass
    return shutil.copy2(src, dst)


def sync_tree(src, dst, **kw):
    shutil.copytree(src, dst, dirs_exist_ok=True, copy_function=_copy_if_newer, **kw)


# the same two rules as packages/core/src/history/name.ts: a placeholder, or an error page's title, is never a book's name
PLACEHOLDER = __import__("re").compile(r"^(un(known|identified|named|titled|specified|determined|available|clear)|anonymous|n/?a|none|null|undefined|not (found|available|known|identified|specified|applicable|sure)|no (name|brand|title|data|info(rmation)?)|(the )?(brand|company|website|web ?site|home ?page|home|index|domain|placeholder|example|test|untitled)|tbd|tba|-+|\?+|\.+)$|^((error|http)\s*)?([1-5]\d{2}\s*[-:.\u2013]?\s*)?(too many requests|access denied|forbidden|(page |file )?not found|service (temporarily )?unavailable|bad gateway|gateway time-?out|internal server error|(an )?error( occurred)?|just a moment\.*|attention required!?(\s*\|.*)?|rate limit(ed| exceeded)?|request blocked|unauthori[sz]ed|site (not found|can.?t be reached)|coming soon|under construction|domain (is )?for sale|parked( domain)?)\.?$", __import__("re").I)
def brand_name(h, host, root):
    """The book's name: the history's brandName when it is a real one, else the web search's (founded.json), else the domain's
    own word capitalised ("town.com" -> "Town"). A placeholder such as "unknown" is never a book's name (town.com, 2026-12-10)."""
    import json, os
    real = lambda n: (n or "").strip() if (n or "").strip() and not PLACEHOLDER.match((n or "").strip()) else None
    n = real(((h or {}).get("brand") or {}).get("brandName"))
    if not n:
        try: n = real(json.load(open(os.path.join(root, host, "founded.json"))).get("brandName"))
        except Exception: n = None
    return n or host.split(".")[0].replace("-", " ").title()
