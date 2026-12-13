"""Read-only on data/: build the prototype's own files from work/folio/data.json and data/<host>/.
Writes, beside index.html: data.json (home, find, drawing, reveal), brand.json (the brand page), hero.json (the dig),
fixtures.json (three synthetic example brands), b/<host>.json (one brand's data.json and brand.json entries, loaded when shown), shelf.json (one record per book for the home shelf) and img/ (captures, logos). Run after extract.py, insights.py, folio_data.py."""
import json, os, glob, shutil, subprocess, random, collections, re
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
ROOT = os.environ.get("BL_DATA", os.path.join(REPO, "data"))
WORK = os.environ.get("BL_WORK", os.path.join(HERE, "..", "work"))
OUT = os.path.abspath(os.path.join(HERE, ".."))
import sys; sys.path.insert(0, HERE)  # python3 -I leaves the script directory off the path
from hosts import sync_tree
F = json.load(open(os.path.join(WORK, "folio", "data.json")))
MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

def behind(dst, src):
    """An image to make again: missing, or older than the capture it is made from (a month re-rendered by ingest --rerender-unsettled)."""
    return not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src)

def sips(src, dst, width, q=55):
    if behind(dst, src):
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", str(q), "--resampleWidth", str(width), src, "--out", dst], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

def plate(host, m, hero):
    """The plate at full width: the viewport capture at 1440 px (-p.jpg) for the book, and the whole page at 1200 px, at most 4800 tall (-f.jpg), for the full-screen viewer."""
    p = os.path.join(OUT, f"img/{host}/{m}-p.jpg")
    if behind(p, hero):
        os.makedirs(os.path.dirname(p), exist_ok=True); im = Image.open(hero).convert("RGB")
        if im.width != 1440: im = im.resize((1440, round(im.height * 1440 / im.width)), Image.LANCZOS)
        im.save(p, "JPEG", quality=72, optimize=True, progressive=True)
    full, f = f"{ROOT}/{host}/snapshots/{m}/full.jpg", os.path.join(OUT, f"img/{host}/{m}-f.jpg")
    if os.path.exists(full) and behind(f, full):
        im = Image.open(full).convert("RGB"); im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
        if im.height > 4800: im = im.crop((0, 0, 1200, 4800))
        im.save(f, "JPEG", quality=58, optimize=True, progressive=True)

def whole(full, f):
    """The whole page at 1200 px, at most 4800 tall, for the full-screen viewer."""
    if os.path.exists(full) and behind(f, full):
        os.makedirs(os.path.dirname(f), exist_ok=True)
        im = Image.open(full).convert("RGB"); im = im.resize((1200, round(im.height * 1200 / im.width)), Image.LANCZOS)
        if im.height > 4800: im = im.crop((0, 0, 1200, 4800))
        im.save(f, "JPEG", quality=58, optimize=True, progressive=True)

# kinds of page where a currency amount is a price; elsewhere it is as likely a funding round or a statistic
PRICED = ("pricing", "product", "other")
def site_of(host, eras):
    """More of the site (opt-in, brandlore pages --read): the picked pages as they looked in each era, from data/<host>/site/facts.json,
    with their pictures under img/<host>/site/<key>/. A reading stands for the era it was read for, matched by the era's start, so a
    later detection that moved the eras drops it until the pages are read again. None, and no pictures, when the option was not used."""
    out_dir = os.path.join(OUT, "img", host, "site")
    try: f = json.load(open(os.path.join(ROOT, host, "site", "facts.json")))
    except Exception: f = None
    by_start, pages = {e["start"]: e["n"] for e in eras}, []
    for p in (f or {}).get("pages") or []:
        by, src_dir = {}, os.path.join(ROOT, host, "site", p["key"], "snapshots")
        for r in p.get("readings") or []:
            n = by_start.get(r.get("start"))
            if n is None: continue
            month = r.get("month")
            cell = {"m": month, "st": r.get("status")}
            hero = os.path.join(src_dir, month or "-", "hero.png")
            if r.get("status") == "ok" and month and os.path.exists(hero):
                dst = "img/%s/site/%s/%s-d.jpg" % (host, p["key"], month); sips(hero, os.path.join(OUT, dst), 640, 60); cell["img"] = dst
                fdst = "img/%s/site/%s/%s-f.jpg" % (host, p["key"], month); whole(os.path.join(src_dir, month, "full.jpg"), os.path.join(OUT, fdst))
                if os.path.exists(os.path.join(OUT, fdst)): cell["full"] = fdst
                for k in ("title", "headline", "archiveUrl"):
                    if r.get(k): cell[k] = r[k]
                if r.get("prices") and p.get("kind") in PRICED: cell["prices"] = r["prices"][:4]
            else:
                if cell["st"] == "ok": cell["st"] = "gap"  # read, but its picture is gone from disk
                if r.get("reason"): cell["why"] = r["reason"]
            by[str(n)] = cell
        read = sorted(c["m"] for c in by.values() if c.get("img"))
        if not read: continue
        seen = [x for x in (p.get("firstSeen"), read[0]) if x]
        last = [x for x in (p.get("lastSeen"), read[-1]) if x]
        pages.append({"key": p["key"], "path": p["path"], "label": p["label"], "kind": p["kind"], "firstSeen": min(seen), "lastSeen": max(last), "byEra": by})
    keep = {p["key"] for p in pages}
    if os.path.isdir(out_dir):  # pictures of pages no longer picked would travel with the book for nothing
        for k in os.listdir(out_dir):
            if k not in keep: shutil.rmtree(os.path.join(out_dir, k), ignore_errors=True)
        if not keep: shutil.rmtree(out_dir, ignore_errors=True)
    if not pages: return None
    starts, appeared = sorted((e["start"], e["n"]) for e in eras), []
    for a in f.get("appeared") or []:
        n = next((k for st, k in reversed(starts) if st <= a["month"]), None)  # the era under way that month; before the first era, none
        if n is not None: appeared.append({"path": a["path"], "label": a["label"], "kind": a["kind"], "m": a["month"], "n": n})
    return {"pages": pages, "appeared": appeared, "every": f.get("every") or "era"}

sync_tree(os.path.join(WORK, "folio", "img"), os.path.join(OUT, "img"))
if os.path.isdir(os.path.join(WORK, "folio", "atlas-spec")): sync_tree(os.path.join(WORK, "folio", "atlas-spec"), os.path.join(OUT, "atlas-spec"))

# ---------- data.json ----------
def lore_of(host):
    """The brand's story from data/<host>/lore.json (brandlore lore): the overview, and per era its title, hook and story, and per
    change its why; sentences only (their fact ids stay in the source). None when the lore has not been written."""
    try: l = json.load(open(f"{ROOT}/{host}/lore.json"))
    except Exception: return None
    t = lambda ss: [x["text"] for x in (ss or []) if x and x.get("text")]
    one = lambda x: (x or {}).get("text") if isinstance(x, dict) else None
    return {"overview": t(l.get("overview")), "model": l.get("model"), "logline": one(l.get("logline")),
            "eras": {str(e["n"]): {"title": e.get("title"), "hook": one(e.get("hook")), "story": t(e.get("story")), "steal": one(e.get("steal")), "credit": one(e.get("credit"))} for e in l.get("eras") or []},
            "why": {str(x["n"]): x["why"]["text"] for x in l.get("boundaries") or [] if x.get("why")}}
data = {}
for host, b in F.items():
    h = json.load(open(f"{ROOT}/{host}/brand-history.json"))
    hist = json.load(open(f"{ROOT}/{host}/history.json")) if os.path.exists(f"{ROOT}/{host}/history.json") else {}
    ever = sorted({c["timestamp"][:4] + "-" + c["timestamp"][4:6] for c in hist.get("captures", [])})
    per = {p["month"]: p["captures"] for p in ((h.get("archive") or {}).get("perMonth") or [])}
    first = ((h.get("archive") or {}).get("firstCapture") or {}).get("ts")
    months = [{"m": m["m"], "cap": m["cap"], "tok": m["tok"], "era": m["era"], "pal": m["pal"][:5], "head": m["head"]} for m in b["months"]]
    # cover: the newest capture whose content guard passes (a lazy page that never loaded shows about 2 of 10 bands)
    # the cover's homepage: the newest of the last four with content down the page (bands) whose first screen had arrived and is
    # not one flat colour (a hero shot before its video played made a cover of headline text on black, 2026-12-10);
    # failing that, the least flat of them
    cs = b.get("covers") or []
    cover = next((c for c in cs if (c.get("bands") or 0) >= 3 and not c.get("unsettled") and (c.get("uniform") is None or c["uniform"] < 0.85)), None) \
        or (min(cs, key=lambda c: (c.get("unsettled", False), c["uniform"] if c.get("uniform") is not None else 1)) if cs else None) or b["latest"]
    draw = {}
    for m in months:
        src = f"{ROOT}/{host}/snapshots/{m['m']}/hero.png"
        if m["cap"] in ("ok", "suspect") and os.path.exists(src):
            dst = f"img/{host}/{m['m']}-d.jpg"; sips(src, os.path.join(OUT, dst), 640); draw[m["m"]] = dst
            plate(host, m["m"], src)
    logos = sorted(glob.glob(f"{ROOT}/{host}/extract/brandlore/*.logo.svg"))
    logo = None
    if logos:
        lm = os.path.basename(logos[-1])[:7]; shutil.copy(logos[-1], os.path.join(OUT, f"img/{host}/logo.svg")); logo = {"m": lm, "img": f"img/{host}/logo.svg"}
    # one logo an era, the first read inside it; a file an earlier build left behind must not stand in for it
    era_months = {next((m for m in (os.path.basename(f)[:7] for f in logos) if e["start"] <= m <= e["end"]), None) for e in b["eras"]} - {None}
    for f in glob.glob(os.path.join(OUT, f"img/{host}/logo-*.svg")):
        if os.path.basename(f)[5:12] not in era_months: os.remove(f)
    data[host] = {"host": host, "name": b["name"], "reading": b["reading"], "lore": lore_of(host), "ownerChange": b.get("ownerChange"), "firstSeen": first[:4] + "-" + first[4:6] if first else (ever[0] if ever else None),
        "ever": ever, "perMonth": per, "window": b["window"], "months": months,
        "eras": [{k: e.get(k) for k in ["n", "start", "end", "colors", "pal", "heading", "title", "type", "conf", "plate"]} for e in b["eras"]],
        "boundaries": [{k: x.get(k) for k in ["start", "type", "conf", "chips"]} for x in b["boundaries"]],
        "insights": [i for i in (b.get("insights") or []) if i["kind"] == "rebrand story"],
        "gallery": b["gallery"], "cover": {"m": cover["m"], "img": cover["img"]}, "cadence": b["cadence"], "draw": draw, "logo": logo,
        "plates": sorted(os.path.basename(f)[:7] for f in glob.glob(os.path.join(OUT, f"img/{host}/*-p.jpg"))),  # months with the 1440 px plate
        "full": sorted(os.path.basename(f)[:7] for f in glob.glob(os.path.join(OUT, f"img/{host}/*-f.jpg"))),  # months with the whole page for the viewer
        "wide": sorted(os.path.basename(f)[:7] for f in glob.glob(os.path.join(OUT, f"img/{host}/*-w.jpg"))),  # months with a sharper 960 px capture
        "logos": sorted(era_months)}  # months whose logo was saved as img/<host>/logo-<m>.svg
    site = site_of(host, b["eras"])
    if site: data[host]["site"] = site  # absent for every book made without the option, so those books are as before
json.dump(data, open(os.path.join(OUT, "data.json"), "w"), separators=(",", ":"), ensure_ascii=False)

# ---------- era logos (the first logo file inside each era) ----------
era_logo = {}
for host, b in data.items():
    have = sorted(os.path.basename(f)[:7] for f in glob.glob(f"{ROOT}/{host}/extract/brandlore/*.logo.svg"))
    for e in b["eras"]:
        inside = [m for m in have if e["start"] <= m <= e["end"]]
        if inside:
            dst = f"img/{host}/logo-{inside[0]}.svg"; shutil.copy(f"{ROOT}/{host}/extract/brandlore/{inside[0]}.logo.svg", os.path.join(OUT, dst))
            era_logo[(host, e["start"])] = {"m": inside[0], "img": dst}

# ---------- gossip lines: one clause of each insight sentence, restated ----------
def gossip_lines(text):
    out = []
    m = re.search(r"swapped (.+?) for (.+?)(?:,| and | while |\.$)", text)
    if m: out.append(("Overheard at", f"{m.group(1)} is out, {m.group(2)} is in"))
    m = re.search(r"primary colour from ([a-z\- ]+?) #\w+ to ([a-z\- ]+?) #\w+", text)
    if m and m.group(1) != m.group(2): out.append(("Seen at", f"{m.group(1)} is out, {m.group(2)} is in"))
    if "switched its page to near-black" in text: out.append(("Seen at", "the lights went down"))
    if "went back to a white page" in text: out.append(("Seen at", "back to a white page"))
    m = re.search(r"accent from ([a-z\- ]+?) #\w+ to ([a-z\- ]+?) #\w+", text)
    if m and m.group(1) != m.group(2): out.append(("Seen at", f"a new {m.group(2)} accent"))
    m = re.search(r"corner radius from (\d+) to (\d+) px", text)
    if m: out.append(("Seen at", f"corners went from {m.group(1)} to {m.group(2)} px"))
    m = re.search(r"headline changed from “.+?” to “(.+?)”", text)
    if m and len(m.group(1)) <= 34: out.append(("Heard at", f"now it says “{m.group(1).rstrip('.')}”"))
    return out
gossip = []
for host, b in data.items():
    for i in b["insights"]:
        ls = gossip_lines(i["text"])
        if ls: gossip.append({"host": host, "name": b["name"], "at": i["at"], "verb": ls[0][0], "line": ls[0][1], "more": [{"verb": v, "line": l} for v, l in ls[1:]], "src": i["text"]})

# ---------- hero.json (the dig) ----------
fossils, windows, dens = [], [], collections.Counter()
for host, b in data.items():
    for m, c in b["perMonth"].items(): dens[m[:4]] += c
    for e in b["eras"]:
        lg = era_logo.get((host, e["start"]))
        if lg: fossils.append({"host": host, "name": b["name"], "m": lg["m"], "img": lg["img"], "era": e["n"], "start": e["start"]})
        else:
            pm = e.get("plate") or e["start"]; img = b["draw"].get(pm) or b["draw"].get(e["start"])
            if img: windows.append({"host": host, "name": b["name"], "m": pm if b["draw"].get(pm) else e["start"], "img": img, "era": e["n"], "start": e["start"]})
json.dump({"fossils": fossils, "windows": windows, "density": dict(sorted(dens.items())), "gossip": gossip}, open(os.path.join(OUT, "hero.json"), "w"), indent=0, ensure_ascii=False)

# ---------- brand.json (the brand page) ----------
def fold(t):
    """Fold a headline repeated whole (X, X X, X X X) to X."""
    if not t: return t
    t = " ".join(t.split())
    for k in range(5, 1, -1):
        L = (len(t) - (k - 1)) / k
        if L == int(L) and L > 0 and " ".join([t[:int(L)]] * k) == t: return t[:int(L)]
    return t
def company_of(h):
    """The company timeline as the page needs it: verified events (the checked note only for deals and renames, whose class cannot say how they ended), where each sits, what was searched."""
    c = h.get("company")
    if not c: return None
    keep = lambda e: {"id": e["id"], "class": e["class"], "date": e["date"], "subject": e.get("subject") or {}, "tier": e["tier"], "weak": e["weak"],
                      "corroboration": e["corroboration"], "gradeCap": e["gradeCap"],
                      **({"note": e["claim"]} if e["class"] in ("acquired_by", "acquisition_of", "rename") and e.get("claim") else {}),
                      "sources": [{k: s.get(k) for k in ["publisher", "url", "publishedAt", "quote", "via", "tier"]} for s in e["sources"]]}
    return {"events": [keep(e) for e in h.get("events") or []],
            "during": {e["start"]: e.get("during") or [] for e in h["eras"]},
            "also": {b["eraStart"]: b.get("alsoAtTheTime") or [] for b in h["boundaries"]},
            "prologue": c["prologue"], "unplaced": c["unplaced"], "sources": c["sources"], "searched": c["searched"], "rejected": c["rejected"], "generatedAt": c["generatedAt"]}

def kit_of(host, era):
    """An era's kit from its plate month's extraction (else the first extracted month in the era): type sizes, palette with
    shares, the button, motion and icons. None when nothing was extracted in the era."""
    d = f"{ROOT}/{host}/extract/brandlore"
    have = sorted(os.path.basename(f)[:7] for f in glob.glob(f"{d}/????-??.json"))
    inside = [m for m in have if m >= era["start"] and (not era.get("end") or m <= era["end"])]
    m = era.get("plate") if era.get("plate") in have else (inside[0] if inside else None)
    if not m: return None
    try: br = json.load(open(f"{d}/{m}.json")).get("brand") or {}
    except Exception: return None
    ty = (br.get("type") or {}).get("typography") or {}; sc = ty.get("scale") or {}; rh = ty.get("rhythm") or {}
    c = br.get("colors") or {}; mo = br.get("motion") or {}; ic = ((br.get("icons") or {}).get("families") or [None])[0] or {}
    head = next((f for f in ty.get("faces") or [] if "heading" in (f.get("roles") or []) and f.get("classification") != "mono"), None)
    return {"m": m, "heroPx": sc.get("heroPx"), "bodyPx": sc.get("bodyPx"), "lh": rh.get("bodyLineHeight"), "trackEm": rh.get("headingTrackingEm"),
            "headFoundry": (head or {}).get("foundry"), "headVariable": (head or {}).get("variable"),
            "palette": [[p["hex"], round(p.get("share") or 0, 3)] for p in (c.get("palette") or [])[:6] if p.get("hex")],
            "button": {"bg": c.get("cta"), "fg": c.get("surface") if (c.get("cta") or "").upper() != (c.get("surface") or "").upper() else c.get("text"), "font": ((br.get("type") or {}).get("heading") or {}).get("family")},
            "motion": " ".join(str(x) for x in [((mo.get("durations") or {}).get("tempo")), f"{(mo.get('durations') or {}).get('medianMs')} ms" if (mo.get("durations") or {}).get("medianMs") else None, (mo.get("easing") or {}).get("family"), f"hover {(mo.get('hover') or {}).get('dominant')}" if (mo.get("hover") or {}).get("dominant") else None] if x) or None,
            "icons": " ".join(str(x) for x in [ic.get("style"), f"{ic.get('strokeWidth')} px stroke" if ic.get("strokeWidth") else None, ic.get("format")] if x) or None,
            "textures": (br.get("style") or {}).get("textures") or [], "keywords": ((br.get("style") or {}).get("keywords") or [])[:4]}

brand = {}
for host, b in F.items():
    h = json.load(open(f"{ROOT}/{host}/brand-history.json"))
    copy = json.load(open(f"{ROOT}/{host}/brand-history/copy.json")) if os.path.exists(f"{ROOT}/{host}/brand-history/copy.json") else {"months": []}
    transient = {t.get("month") for t in ((h.get("markers") or {}).get("transients") or [])}
    runs = []
    for c in copy["months"]:
        hl = fold(c.get("headline"))
        if not hl or c["month"] in transient: continue
        sub = " ".join((c.get("subhead") or "").replace("\u200d", "").replace("\u200b", "").split()) or None
        if runs and runs[-1]["text"] == hl: runs[-1]["to"] = c["month"]; runs[-1]["n"] += 1; runs[-1]["sub"] = runs[-1].get("sub") or sub
        else: runs.append({"text": hl, "from": c["month"], "to": c["month"], "n": 1, "sub": sub})
    runs = [r for r in runs if r["n"] >= 2]  # a run needs at least two snapshots
    bmap = {x["eraStart"]: x for x in h["boundaries"]}
    brand[host] = {
        "boundaries": [{**{k: x.get(k) for k in ["start", "then", "now", "tsPrev", "tsFirst", "type", "seen", "conf", "chips", "kept", "provisional", "verdict", "model"]},
                        "between": bmap.get(x["start"], {}).get("between"), "kindsDisagree": bmap.get(x["start"], {}).get("kindsDisagree"),
                        "confidenceParts": bmap.get(x["start"], {}).get("confidenceParts"), "suspect": bmap.get(x["start"], {}).get("suspectCapture")} for x in b["boundaries"]],
        "eras": [{**{k: e.get(k) for k in ["n", "start", "end", "plate", "colors", "pal", "heading", "body", "faces", "radius", "radPx", "depth", "style", "contrast", "specimen", "specimenFamily"]},
                  "logo": era_logo.get((host, e["start"])), "kit": kit_of(host, e)} for e in b["eras"]],
        "survival": [s for s in (h.get("survival") or []) if s.get("heirloom")],
        "headlines": runs, "cadence": h.get("cadence"), "url": b.get("url"),
        "company": company_of(h),
    }
json.dump(brand, open(os.path.join(OUT, "brand.json"), "w"), separators=(",", ":"), ensure_ascii=False)
# one file per brand, b/<host>.json {d, br}: the page loads a brand's data when that brand is shown, so the home stays light at any number of books
os.makedirs(os.path.join(OUT, "b"), exist_ok=True)
for f in glob.glob(os.path.join(OUT, "b", "*.json")):
    if os.path.basename(f)[:-5] not in data: os.remove(f)
for host, d in data.items():
    json.dump({"d": d, "br": brand.get(host)}, open(os.path.join(OUT, "b", f"{host}.json"), "w"), separators=(",", ":"), ensure_ascii=False)

# ---------- fixtures.json: three synthetic example brands built from real captures ----------
random.seed(7)
def months_between(a, b):
    y, m = int(a[:4]), int(a[5:]); out = []
    while f"{y}-{m:02d}" <= b:
        out.append(f"{y}-{m:02d}"); m += 1
        if m > 12: y += 1; m = 1
    return out
def era_obj(n, start, end, col, conf=None, typ=None):
    return {"n": n, "start": start, "end": end, "colors": {"primary": col, "cta": col, "accent": col, "surface": "#FFFFFF", "text": "#111111"}, "pal": [[col, 0.5, 0]], "heading": None, "title": None, "type": typ, "conf": conf, "plate": start}
fx = {}
# every example is built from one source brand: the one with the most readable captures (ties by host), whichever brands are on file.
# Examples never show the source's logo or company events: they carry no mark (steady, sparse) or a plain generated wordmark (busy).
SRC_HOST = sorted(data, key=lambda h: (-len(data[h]["draw"]), h))[0]; SRC = data[SRC_HOST]
src_ms = sorted(SRC["draw"]); last = SRC["months"][-1]["m"]
def shift(m, k):
    y, mo = int(m[:4]), int(m[5:]) - 1 + k; return f"{y + mo // 12}-{mo % 12 + 1:02d}"
def wordmark(host, text):
    dst = f"img/{host}/logo.svg"; os.makedirs(os.path.join(OUT, f"img/{host}"), exist_ok=True)
    w = 22 * len(text) + 40
    open(os.path.join(OUT, dst), "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} 48"><circle cx="20" cy="24" r="14" fill="#111"/><text x="44" y="35" font-family="Helvetica, Arial, sans-serif" font-size="34" font-weight="700" letter-spacing="-1" fill="#111">{text}</text></svg>')
    return {"m": last, "img": dst}
ms = months_between(shift(last, -59), last); recent = src_ms[-28:]
fx["steady.example"] = {"host": "steady.example", "name": "Steady", "example": True, "reading": {"startMonth": ms[0], "confidence": "high"},
    "months": [{"m": m, "cap": "ok", "tok": "ok", "era": ms[0], "pal": [["#5E6AD2", 1, 0]], "head": None} for m in ms],
    "eras": [era_obj(1, ms[0], last, "#5E6AD2")], "boundaries": [], "draw": {m: SRC["draw"][recent[i % len(recent)]] for i, m in enumerate(ms)}, "logo": None,
    "brand": {"boundaries": [], "eras": [{"n": 1, "start": ms[0], "end": last, "colors": {"primary": "#5E6AD2"}, "logo": None}],
              "survival": [{"trackId": "t:colour:steady", "kind": "colour", "role": "primary", "shades": [{"hex": "#5E6AD2", "from": ms[0], "to": last}], "since": ms[0], "until": last, "eras": {"n": 1, "of": 1}, "heirloom": True, "headline": True, "neutral": False}],
              "headlines": [], "cadence": {"intervals": [], "n": 0, "breaks": [], "now": last, "monthsSinceLastBreak": None}}}
ms = months_between(SRC["months"][0]["m"], last); cuts = sorted(random.sample(range(3, len(ms) - 2), 21)); starts = [0] + cuts
cols = ["#FF5A5F", "#00A699", "#FC642D", "#484848", "#007A87", "#FFB400", "#D30E74", "#1D95CB", "#7B0051", "#3FB34F"]; eras = []; bds = []
for i, s0 in enumerate(starts):
    e0 = ms[s0]; e1 = ms[(starts[i + 1] - 1) if i + 1 < len(starts) else len(ms) - 1]
    conf = None if i == 0 else random.choice(["high", "medium", "low", "low", "low"]); typ = None if i == 0 else ("rebrand" if conf == "high" else random.choice(["redesign", "refresh"]))
    eras.append(era_obj(i + 1, e0, e1, cols[i % len(cols)], conf, typ))
    if i: bds.append({"start": e0, "type": typ, "conf": conf, "chips": [{"component": "primary", "before": cols[(i - 1) % len(cols)], "after": cols[i % len(cols)], "contribution": 0.2, "deltaE": 0.3}]})
# one rolled-back look, so the retcon rule has a case to show: the first short era (at most 6 months) is followed by a return to the colour before it
for i in range(1, len(eras) - 1):
    e = eras[i]
    if (int(e["end"][:4]) - int(e["start"][:4])) * 12 + int(e["end"][5:]) - int(e["start"][5:]) + 1 <= 6:
        back = eras[i - 1]["colors"]["primary"]; eras[i + 1] = era_obj(i + 2, eras[i + 1]["start"], eras[i + 1]["end"], back, eras[i + 1]["conf"], eras[i + 1]["type"])
        bds[i]["chips"] = [{"component": "primary", "before": e["colors"]["primary"], "after": back, "contribution": 0.2, "deltaE": 0.3}]
        if i + 1 < len(bds): bds[i + 1]["chips"] = [{"component": "primary", "before": back, "after": eras[i + 2]["colors"]["primary"], "contribution": 0.2, "deltaE": 0.3}]
        break
era_at = lambda m, E: next(e["start"] for e in reversed(E) if e["start"] <= m)
fx["busy.example"] = {"host": "busy.example", "name": "Busy", "example": True, "reading": {"startMonth": ms[0], "confidence": "medium"},
    "months": [{"m": m, "cap": "ok" if m in SRC["draw"] else "unsampled", "tok": "ok", "era": era_at(m, eras), "pal": [], "head": None} for m in ms],
    "eras": eras, "boundaries": bds, "draw": {m: SRC["draw"][m] for m in ms if m in SRC["draw"]}, "logo": wordmark("busy.example", "Busy"),
    "brand": {"boundaries": bds, "eras": eras, "survival": [], "headlines": [], "cadence": None}}
# sparse: the source's own eras with two long archive gaps (15-35% and 62-77% of the window) and captures only in January and July
ms = [x["m"] for x in SRC["months"]]; g = lambda a, b: (ms[int(len(ms) * a)], ms[int(len(ms) * b)])
(g1a, g1b), (g2a, g2b) = g(.15, .35), g(.62, .77)
def cap(m):
    if g1a <= m <= g1b or g2a <= m <= g2b: return "gap"
    return "ok" if int(m[5:]) in (1, 7) and m in SRC["draw"] else "unsampled"
mo = [{**x, "cap": cap(x["m"])} for x in SRC["months"]]
sb = {**brand[SRC_HOST], "company": None, "eras": [{**e, "logo": None} for e in brand[SRC_HOST]["eras"]]}
fx["sparse.example"] = {"host": "sparse.example", "name": "Sparse", "example": True, "reading": {"startMonth": ms[0], "confidence": "low"},
    "months": mo, "eras": SRC["eras"], "boundaries": SRC["boundaries"], "draw": {x["m"]: SRC["draw"][x["m"]] for x in mo if x["cap"] == "ok"}, "logo": None, "brand": sb}
json.dump(fx, open(os.path.join(OUT, "fixtures.json"), "w"), separators=(",", ":"))
# ---------- shelf.json: one small record per book, everything the home shelf draws without loading data.json ----------
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")
def rel_lum(x):
    n = int(x[1:], 16); ch = lambda v: v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch((n >> 16 & 255) / 255) + 0.7152 * ch((n >> 8 & 255) / 255) + 0.0722 * ch((n & 255) / 255)
def era_colour(e):
    """The chapter colour, the same rule as chaptersOf() in index.html: the first of primary, accent, cta that is a hex and not near-white."""
    c = e.get("colors") or {}; xs = [c.get(k) for k in ("primary", "accent", "cta")]
    return next((x for x in xs if x and HEX.match(x) and rel_lum(x) < 0.9), None) or next((x for x in xs if x and HEX.match(x)), None) or "#777777"
def dark_site(path):
    """The site itself is dark: the median brightness of its capture, centre-cropped to the 21 x 25 cover grid, is under 0.2 (mosaic.js DARK_SITE).
    Decided here, once, so a cover's cloth never changes colour after the page has drawn it."""
    try: im = Image.open(os.path.join(OUT, path)).convert("RGB")
    except Exception: return False
    w, h = im.size; sw = min(w, h * 21 / 25); sh = sw * 25 / 21
    px = list(im.crop((round((w - sw) / 2), 0, round((w + sw) / 2), round(sh))).resize((21, 25), Image.BOX).getdata())
    lum = sorted((0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 for r, g, b in px)
    return lum[len(lum) // 2] < 0.2
def oklch_c(x):
    """OKLCH lightness and chroma of a hex colour (the same maths as tone.js), for telling a real colour from a grey."""
    n = int(x[1:], 16); lin = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    r, g, b = (lin((n >> 16 & 255) / 255), lin((n >> 8 & 255) / 255), lin((n & 255) / 255))
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3); m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3); s_ = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s_; A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s_; B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s_
    return L, (A * A + B * B) ** 0.5
def chromatic(x):
    """A real colour: chroma over 0.06 and lightness between 0.3 and 0.92, so navy text and near-white tints do not count."""
    if not x or not HEX.match(x): return False
    L, C = oklch_c(x); return C > 0.06 and 0.3 < L < 0.92
def signature(eras, spans):
    """The brand's signature colour: the chromatic colour (primary, cta or accent) it kept longest, weighted by each era's months; ties go to the later one, then to the primary, the cta and the accent in that order, so every build agrees."""
    w = {}
    for i, e in enumerate(eras):
        c = e.get("colors") or {}
        for k, x in enumerate(dict.fromkeys(v.upper() for v in (c.get("primary"), c.get("cta"), c.get("accent")) if chromatic(v))): w[x] = (w.get(x, (0,))[0] + spans[i]["months"], i, -k)
    return max(w, key=lambda x: w[x]) if w else None
def months_in(a, b): return (int(b[:4]) - int(a[:4])) * 12 + int(b[5:]) - int(a[5:]) + 1
def book(b, ran):
    eras = b["eras"]; last = b["months"][-1]["m"] if b.get("months") else eras[-1]["end"]
    spans = []
    for i, e in enumerate(eras):
        nxt = eras[i + 1] if i + 1 < len(eras) else None
        dr = b.get("draw") or {}; shot = dr.get(e.get("plate") or e["start"]) or dr.get(e["start"])  # the era's own homepage, for the woven wall
        spans.append({"start": e["start"], "end": last if nxt is None else e["end"], "colour": era_colour(e), "months": max(1, months_in(e["start"], nxt["start"]) - 1 if nxt else months_in(e["start"], last)), "shot": shot})
    now = eras[-1]; pal = [x[0] for x in (now.get("pal") or []) if x and x[0] and HEX.match(x[0])]
    cm = (b.get("cover") or {}).get("m"); cover = (b.get("cover") or {}).get("img") or (b["draw"][max(b["draw"])] if b.get("draw") else None)
    full = f"img/{b['host']}/{cm}-f.jpg" if cm and cm in (b.get("full") or []) else None  # the whole page of the cover month, for the mosaic's crop
    nc = now.get("colors") or {}; acc = next((x for x in (nc.get("accent"), nc.get("cta")) if chromatic(x)), None)
    return {"host": b["host"], "brand": b["name"], "n": len(eras), "spans": spans, "colour": spans[-1]["colour"], "palette": pal[:6],
            "accent": acc, "signature": signature(eras, spans), "face": now.get("heading"), "dark": dark_site(cover),
            "logo": (b.get("logo") or {}).get("img"), "cap": cover, "full": full, "logline": ((b.get("lore") or {}).get("logline")), "read": len(b.get("draw") or {}), "from": eras[0]["start"][:4], "last": last, "ran": ran,
            **({"example": True} if b.get("example") else {})}
def ran_at(host):
    try: return json.load(open(f"{ROOT}/{host}/brand-history.json")).get("generatedAt")
    except Exception: return None
shelf = [book(b, ran_at(h)) for h, b in data.items()] + [book(b, None) for b in fx.values()]
# a brand still running (captures on disk, no eras yet) stands as an unbound spine; it opens nothing until it is built
from hosts import hosts as built_hosts
done = set(built_hosts(ROOT)) | set(data)
for h in sorted(os.listdir(ROOT)) if os.path.isdir(ROOT) else []:
    snaps = os.path.join(ROOT, h, "snapshots")
    if h in done or "." not in h or not os.path.isdir(snaps): continue
    read = sum(1 for m in os.listdir(snaps) if os.path.exists(os.path.join(snaps, m, "hero.png")))
    if read: shelf.append({"host": h, "brand": h, "binding": True, "read": read, "ran": None, "n": 0, "spans": [], "palette": [], "logo": None, "cap": None})
# newest run first among built books; binding spines lead (they are what is happening now); examples last
built = sorted([x for x in shelf if not x.get("binding") and not x.get("example")], key=lambda x: x["ran"] or "", reverse=True)
# catalogue numbers: the order brands came onto this machine (their data folder's creation), so a number never changes when another brand is run; examples follow
def bound_at(h):
    st = os.stat(os.path.join(ROOT, h)) if os.path.isdir(os.path.join(ROOT, h)) else None
    return (getattr(st, "st_birthtime", st.st_ctime) if st else float("inf"), h)
for i, x in enumerate(sorted(built, key=lambda x: bound_at(x["host"])) + [x for x in shelf if x.get("example")]): x["no"] = i + 1
shelf = [x for x in shelf if x.get("binding")] + built + [x for x in shelf if x.get("example")]
# No book goes on the shelf under a placeholder or an error page's title ("unknown", "Unidentified", "429 Too Many Requests"): hosts.brand_name
# already replaces those, so one here means a new way to get a non-name; the build stops and says which book.
from hosts import PLACEHOLDER as _NO_NAME
_nameless = [r["host"] for r in shelf if not r.get("binding") and (not str(r.get("brand") or "").strip() or _NO_NAME.match(str(r["brand"]).strip()))]
if _nameless: sys.exit("a book has no real name: " + ", ".join(_nameless) + " (see build/hosts.py brand_name)")
json.dump(shelf, open(os.path.join(OUT, "shelf.json"), "w"), separators=(",", ":"), ensure_ascii=False)

# ---------- WebP: the JPEGs stay as the build's cache; each gets a WebP beside it (a quarter to two thirds smaller), and when every one
# encodes, the files the page reads point at the WebPs. Without cwebp or Pillow's WebP the site stays on JPEG and works the same. ----------
def webp(src):
    dst = src[:-4] + ".webp"
    if os.path.exists(dst) and os.path.getmtime(dst) >= os.path.getmtime(src): return True
    if shutil.which("cwebp"):
        return subprocess.run(["cwebp", "-quiet", "-q", "70", "-m", "6", src, "-o", dst], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
    try:
        from PIL import Image
        Image.open(src).save(dst, "WEBP", quality=70, method=6); return True
    except Exception: return False
jpgs = glob.glob(os.path.join(OUT, "img", "**", "*.jpg"), recursive=True)
if jpgs and all(webp(f) for f in jpgs):
    for f in glob.glob(os.path.join(OUT, "img", "**", "*.webp"), recursive=True):
        if not os.path.exists(f[:-5] + ".jpg"): os.remove(f)  # a capture the build no longer makes
    # each image address carries its file's time (?v=), so a month's picture made again after a re-render is never served from a
    # browser's cache; the page's own plate and whole-page addresses take their brand's newest image time
    stamp = lambda rel: int(os.path.getmtime(os.path.join(OUT, rel))) if os.path.exists(os.path.join(OUT, rel)) else 0
    to_webp = lambda t: re.sub(r'"(img/[^"?]+)\.jpg"', lambda m: f'"{m.group(1)}.webp?v={stamp(m.group(1) + ".webp")}"', t)
    newest = lambda host: max([int(os.path.getmtime(x)) for x in glob.glob(os.path.join(OUT, "img", host, "*.webp"))] or [0])
    for f in ["data.json", "brand.json", "hero.json", "fixtures.json", "shelf.json"] + [os.path.join("b", x) for x in os.listdir(os.path.join(OUT, "b"))]:
        q = os.path.join(OUT, f); t = to_webp(open(q).read())
        if f.startswith("b" + os.sep): t = t.replace('{"d":{', '{"d":{"imgx":".webp?v=%d",' % newest(os.path.basename(f)[:-5]), 1)
        open(q, "w").write(t)
    print("images: WebP", len(jpgs))
else: print("images: JPEG (no WebP encoder, or an image failed)")
for f in ["data.json", "brand.json", "hero.json", "fixtures.json", "shelf.json"]: print(f, os.path.getsize(os.path.join(OUT, f)))
