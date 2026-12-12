"""Read-only: build folio/data.json and images for the Folio prototype from brand-history.json plus the atlas extract."""
import json, os, subprocess, shutil, re, collections
import os
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
WORK = os.environ.get("BL_WORK", os.path.join(HERE, "..", "work"))
from PIL import Image
ROOT = os.environ.get("BL_DATA", os.path.join(REPO, "data"))
ATLAS = os.path.join(WORK, "atlas")
OUT = os.path.join(WORK, "folio")
A = json.load(open(f"{ATLAS}/data.json"))
SPEC = json.load(open(f"{ATLAS}/specimens/manifest.json")) if os.path.exists(f"{ATLAS}/specimens/manifest.json") else {}  # specimens are rendered separately; see README
import sys; sys.path.insert(0, HERE)  # python3 -I leaves the script directory off the path
from hosts import brand_name, hosts, sync_tree
HOSTS = [h for h in hosts(ROOT) if h in A]

def img(host, month, width, tag):
    src = f"{ROOT}/{host}/snapshots/{month}/hero.png"
    if not month or not os.path.exists(src): return None
    os.makedirs(f"{OUT}/img/{host}", exist_ok=True)
    dst = f"{OUT}/img/{host}/{month}-{tag}.jpg"
    if not os.path.exists(dst) or os.path.getmtime(dst) < os.path.getmtime(src):  # made again after a re-render
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "62" if width > 400 else "50", "--resampleWidth", str(width), src, "--out", dst], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return f"img/{host}/{month}-{tag}.jpg"

def bands(path, k=10):
    """Content guard: how many of k horizontal bands carry anything besides the page background.
    A capture whose lazy content never loaded shows a nav bar and then blank paper (about 2 of 10)."""
    if not path: return None
    im = Image.open(f"{OUT}/{path}").convert("RGB").resize((160, 100))
    px = list(im.getdata())
    q = collections.Counter((r // 8, g // 8, b // 8) for r, g, b in px).most_common(1)[0][0]
    bg = (q[0] * 8 + 4, q[1] * 8 + 4, q[2] * 8 + 4)
    on = [max(abs(p[0] - bg[0]), abs(p[1] - bg[1]), abs(p[2] - bg[2])) > 24 for p in px]
    n = len(on) // k
    return sum(1 for i in range(k) if sum(on[i * n:(i + 1) * n]) / n > 0.01)

def first_screen(host, month):
    """The capture's own word on its first screen: the share of one colour (uniformFraction) and whether it was shot before it had
    arrived (packages/core/src/ingest/settle.ts unsettledReason: a hero video not ready or not playing, first-screen images broken)."""
    try: meta = json.load(open(f"{ROOT}/{host}/snapshots/{month}/meta.json"))
    except Exception: return None, False
    ok = [a for a in meta.get("attempts", []) if a.get("result") == "ok"]
    f = (ok[-1].get("facts") or {}) if ok else {}
    st = f.get("settle")
    if st: unsettled = not st.get("videosReady", True) or (st.get("imagesBroken") or 0) > 0
    else:
        big = [v for v in ((f.get("motionProbe") or {}).get("videos") or []) if (v.get("viewportShare") or 0) >= 0.2]
        unsettled = bool(big) and not any(v.get("playing") for v in big)
    return f.get("uniformFraction"), unsettled

def dims(path):
    if not path: return None
    with Image.open(f"{OUT}/{path}") as im: return list(im.size)

out = {}
for host in HOSTS:
    h = json.load(open(f"{ROOT}/{host}/brand-history.json")); a = A[host]
    am = {m["m"]: m for m in a["months"]}
    url = h.get("url") or f"https://{host}/"
    months = []
    for m in h["months"]:
        x = am.get(m["month"], {})
        months.append({"m": m["month"], "cap": m["capture"], "tok": m["tokens"], "ts": m.get("ts"), "era": m.get("inEra"), "band": m.get("inBand"),
                       "roles": m.get("roles"), "pal": [[p["hex"], p["share"]] for p in (m.get("palette") or [])[:6]], "head": x.get("head")})
    readable = [m for m in months if m["cap"] in ("ok", "suspect") and m["ts"]]
    latest = readable[-1] if readable else None
    # cover candidates for FIG. 0: the last four readable months, newest first, each with its content guard
    covers = []
    for m in reversed(readable[-4:]):
        ci = img(host, m["m"], 1200, "c")
        if ci: uf, un = first_screen(host, m["m"]); covers.append({"m": m["m"], "ts": m["ts"], "img": ci, "bands": bands(ci), "uniform": uf, "unsettled": un})
    ae = {e["start"]: e for e in a["eras"]}
    eras = []
    for e in h["eras"]:
        x = ae.get(e["start"], {}); rep = e.get("representative") or {}; tk = rep.get("tokens") or {}
        spec = next((f for f in (SPEC.get(host, {}).get(e["start"]) or []) if f.get("status") == "ok" and f.get("role") == "heading"), None) or next((f for f in (SPEC.get(host, {}).get(e["start"]) or []) if f.get("status") == "ok"), None)
        plate_ts = next((m["ts"] for m in months if m["m"] == e.get("plateMonth")), None)
        eras.append({
            "id": e["id"], "n": e["number"], "start": e["start"], "end": e["end"], "plate": e.get("plateMonth"), "plateTs": plate_ts,
            "type": e.get("changeType"), "conf": e.get("confidence"), "used": e.get("monthsUsed"), "held": e.get("durationToNextMonths"),
            "title": e.get("titleDraft"), "colors": x.get("colors"), "pal": x.get("pal"), "heading": x.get("heading"), "body": x.get("body"),
            "faces": x.get("faces"), "radius": x.get("radius"), "radPx": x.get("radPx"), "depth": x.get("depth"), "style": x.get("style"), "kw": x.get("kw"),
            "voice": (x.get("voice") or {}).get("one_line"), "verdict": x.get("verdict"), "imagery": x.get("imagery"), "logo": x.get("logo"),
            "heroMed": x.get("heroMed"), "uncertain": x.get("uncertain"), "contrast": x.get("contrastCalc"),
            "plateImg": img(host, e.get("plateMonth"), 960, "w"), "specimen": ("../atlas-spec/" + spec["image"].split("specimens/")[1]) if spec else None,
            "specimenFamily": spec.get("family") if spec else None,
        })
        eras[-1]["plateBands"] = bands(eras[-1]["plateImg"])
    bnds = []
    for b in h["boundaries"]:
        ab = next((y for y in a["boundaries"] if y["id"] == b["id"]), {})
        ev = ab.get("events") or {}
        bnds.append({
            "id": b["id"], "start": b["eraStart"], "prev": b["prevMonth"], "first": b["firstMonth"], "then": b.get("thenMonth"), "now": b.get("nowMonth"),
            "tsPrev": b.get("tsPrev"), "tsFirst": b.get("tsFirst"), "days": b.get("days"), "type": b.get("changeType"), "seen": b.get("seenKind"),
            "conf": b.get("confidence"), "score": b.get("openingScore"), "openedBy": b.get("openedBy"), "chips": b.get("chips"), "kept": b.get("kept"),
            "provisional": b.get("provisional"), "why": (b.get("why") or {}).get("status"),
            "verdict": ((b.get("reading") or {}).get("verdict") or {}), "model": (b.get("reading") or {}).get("model"),
            "thenImg": img(host, b.get("thenMonth"), 960, "w"), "nowImg": img(host, b.get("nowMonth"), 960, "w"),
            "events": {k: v for k, v in (ev.get("counts") or {}).items()} if ev else None,
        })
    token_months = [m["m"] for m in months if m["tok"] in ("measured", "reused") and m["cap"] in ("ok", "suspect")]
    step = max(1, len(token_months) // 40)
    gallery = [m for i, m in enumerate(token_months) if i % step == 0]
    for m in gallery: img(host, m, 240, "s")
    out[host] = {
        "host": host, "url": url, "name": brand_name(h, host, ROOT), "window": h["brand"].get("window"), "reading": h["brand"].get("reading"), "ownerChange": h["brand"].get("ownerChange"),
        "prologue": h["brand"].get("prologue"), "cadence": h.get("cadence"), "headlines": (h.get("quality") or {}).get("headlines"),
        "months": months, "eras": eras, "boundaries": bnds, "survival": a.get("survival"), "insights": a.get("insights"), "logoRuns": a.get("logoRuns"),
        "latest": {"m": latest["m"], "ts": latest["ts"], "img": img(host, latest["m"], 1200, "c")} if latest else None,
        "covers": covers,
        "gallery": [{"m": m, "img": f"img/{host}/{m}-s.jpg", "era": next((x["era"] for x in months if x["m"] == m), None)} for m in gallery],
        "repositionings": (h.get("markers") or {}).get("repositionings"), "transients": (h.get("markers") or {}).get("transients"),
    }
# specimens copied beside the prototype (images only)
if os.path.exists(f"{OUT}/atlas-spec"): shutil.rmtree(f"{OUT}/atlas-spec")
if os.path.isdir(f"{ATLAS}/specimens"): sync_tree(f"{ATLAS}/specimens", f"{OUT}/atlas-spec", ignore=shutil.ignore_patterns("manifest.json"))
for host in HOSTS:
    for e in out[host]["eras"]:
        if e["specimen"]:
            e["specimen"] = e["specimen"].replace("../atlas-spec/", "atlas-spec/")
            e["specimenSize"] = dims(e["specimen"])
json.dump(out, open(f"{OUT}/data.json", "w"), ensure_ascii=False, separators=(",", ":"))
print("data.json", os.path.getsize(f"{OUT}/data.json"))
