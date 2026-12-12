"""Read-only: gather visual data for the atlas page from data/<host>/ into atlas/data.json and atlas/thumbs/."""
import json, os, subprocess, sys, base64, collections
import os
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
WORK = os.environ.get("BL_WORK", os.path.join(HERE, "..", "work"))
ROOT = os.environ.get("BL_DATA", os.path.join(REPO, "data"))
OUT = os.path.join(WORK, "atlas")
sys.path.insert(0, HERE)  # python3 -I leaves the script directory off the path
from hosts import brand_name, hosts
HOSTS = hosts(ROOT)

def load(p, default=None):
    try:
        with open(p) as f: return json.load(f)
    except Exception: return default

def thumb(host, month):
    src = f"{ROOT}/{host}/snapshots/{month}/hero.png"
    if not os.path.exists(src): return None
    os.makedirs(f"{OUT}/thumbs/{host}", exist_ok=True)
    dst = f"{OUT}/thumbs/{host}/{month}.jpg"
    if not os.path.exists(dst):
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "55", "--resampleWidth", "480", src, "--out", dst],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return f"thumbs/{host}/{month}.jpg"

def logo_uri(host, fname):
    if not fname: return None
    p = f"{ROOT}/{host}/extract/brandlore/{fname}"
    if not os.path.exists(p) or os.path.getsize(p) > 60000: return None
    mime = "image/svg+xml" if p.endswith(".svg") else "image/png" if p.endswith(".png") else None
    if not mime: return None
    return f"data:{mime};base64," + base64.b64encode(open(p, "rb").read()).decode()


def hero_px(host, month):
    r = load(f"{ROOT}/{host}/extract/brandlore/{month}.json")
    try: return r["brand"]["type"]["typography"]["scale"]["heroPx"]
    except Exception: return None

def cta_probe(host, month):
    m = load(f"{ROOT}/{host}/snapshots/{month}/meta.json")
    if not m: return None
    for a in reversed(m.get("attempts", [])):
        f = a.get("facts") or {}
        if f.get("ctaProbe"):
            c = f["ctaProbe"]; return {k: c.get(k) for k in ["text", "backgroundColor", "color", "borderRadius", "height", "fontWeight", "boxShadow"]}
    return None

def full_thumb(host, month):
    src = f"{ROOT}/{host}/snapshots/{month}/full.jpg"
    if not os.path.exists(src): return None
    os.makedirs(f"{OUT}/full/{host}", exist_ok=True)
    dst = f"{OUT}/full/{host}/{month}.jpg"
    if not os.path.exists(dst):
        subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "50", "--resampleWidth", "360", src, "--out", dst], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    return f"full/{host}/{month}.jpg"

atlas = {}
for host in HOSTS:
    d = f"{ROOT}/{host}"
    h = load(f"{d}/brand-history.json"); e = load(f"{d}/eras.json"); cand = load(f"{d}/events/candidates.json", {}); lanes = load(f"{d}/events/lanes.json", {})
    copy = {r["month"]: r for r in (load(f"{d}/brand-history/copy.json", {}) or {}).get("months", [])}
    ledger = load(f"{d}/ledger.json", {})
    ing = load(f"{d}/ingest.json", {})
    eraVerdict = {x["start"]: x for x in e["eras"]}
    months = []
    for m in h["months"]:
        r = m.get("roles")
        months.append({
            "m": m["month"], "cap": m["capture"], "tok": m["tokens"], "era": m.get("inEra"), "band": m.get("inBand"),
            "roles": r, "pal": [[p["hex"], p["share"]] for p in (m.get("palette") or [])[:6]],
            "hd": (m.get("faces") or {}).get("heading", {}).get("displayName"), "bd": (m.get("faces") or {}).get("body", {}).get("displayName"),
            "hdc": (m.get("faces") or {}).get("heading", {}).get("classification"), "hdk": (m.get("faces") or {}).get("heading", {}).get("key"),
            "rad": m.get("radius"), "radPx": m.get("radiusPx"), "depth": m.get("depth"),
            "style": (m.get("style") or {}).get("class"), "kw": ((m.get("style") or {}).get("keywords") or [])[:4],
            "score": m.get("score"), "comp": m.get("components"),
            "motion": m.get("motion"), "icons": m.get("icons"),
            "head": (copy.get(m["month"]) or {}).get("headline"), "title": (copy.get(m["month"]) or {}).get("title"),
            "dmg": (m.get("damage") or {}).get("damaged"), "incoh": (m.get("coherence") or {}).get("incoherent"),
            "src": m.get("roleSource"), "logo": m.get("logo"), "heroPx": hero_px(host, m["month"]) if m.get("tokens") in ("measured", "reused") else None,
            "cta": cta_probe(host, m["month"]),
        })
    okMonths = [x["m"] for x in months if x["cap"] in ("ok", "suspect")]
    eras = []
    for er in h["eras"]:
        rep = er.get("representative") or {}; tk = rep.get("tokens") or {}
        st = tk.get("style") or {}; ty = tk.get("type") or {}
        v = eraVerdict.get(er["start"], {})
        voice = (er.get("reading") or {}).get("voice") or {}
        faces = ((ty.get("typography") or {}).get("faces") or [])[:3]
        eras.append({
            "id": er["id"], "n": er["number"], "start": er["start"], "end": er["end"], "plate": er.get("plateMonth"),
            "type": er.get("changeType"), "conf": er.get("confidence"), "dur": er.get("durationToNextMonths"), "used": er.get("monthsUsed"),
            "colors": {k: (tk.get("colors") or {}).get(k) for k in ["primary", "cta", "accent", "surface", "text"]},
            "pal": [[p["hex"], p.get("share"), p.get("area")] for p in ((tk.get("colors") or {}).get("palette") or [])[:8]],
            "heading": (ty.get("heading") or {}).get("family"), "body": (ty.get("body") or {}).get("family"),
            "faces": [{"family": f.get("family"), "cls": f.get("classification"), "foundry": f.get("foundry"), "weights": f.get("weights")} for f in faces],
            "scale": (ty.get("typography") or {}).get("scale"),
            "radius": (tk.get("shape") or {}).get("radius"), "radPx": (tk.get("shape") or {}).get("radiusPx"), "depth": (tk.get("elevation") or {}).get("shadowDepth"),
            "style": st.get("primary"), "kw": (st.get("keywords") or [])[:6], "textures": st.get("textures"), "drivers": st.get("drivers"), "tags": st.get("tags"),
            "scores": st.get("scores"),
            "voice": {k: voice.get(k) for k in ["one_line", "tone", "audience", "cta_verb", "category_phrase", "person"]},
            "verdict": {k: (v.get("verdict") or {}).get(k) for k in ["verdict", "layout", "changes", "imagery", "note", "confidence"]} if v.get("verdict") else None,
            "sig": v.get("signatureChanges"), "sigLabels": v.get("signatureLabels"),
            "insights": er.get("insights"),
            "logo": logo_uri(host, (tk.get("logo") or {}).get("file")),
            "thumb": thumb(host, er.get("plateMonth")) if er.get("plateMonth") else None,
            "full": full_thumb(host, er.get("plateMonth")) if er.get("plateMonth") else None,
            "contrast": (er.get("insights") or {}).get("contrast"), "typeScale": (er.get("insights") or {}).get("typeScale"),
            "layout": (er.get("insights") or {}).get("layout"), "imagery": (v.get("verdict") or {}).get("imagery"),
            "textSource": ((rep.get("evidenceBy") or {}).get("text") or {}), "spread": rep.get("spread"),
            "ctaVerb": voice.get("cta_verb"), "plateCta": cta_probe(host, er.get("plateMonth")) if er.get("plateMonth") else None,
            "fontFiles": [{"family": f.get("family"), "key": f.get("key"), "file": f.get("file"), "source": f.get("source")} for f in faces],
        })
    bnds = []
    for b in h["boundaries"]:
        evb = next((x for x in cand.get("boundaries", []) if x["id"] == b["id"]), None)
        ev = None
        if evb and evb.get("result"):
            byk = collections.defaultdict(list)
            for c in evb["result"]["candidates"]: byk[c["kind"]].append(c)
            ev = {"counts": evb["result"].get("counts", {}).get("byKind"), "core": evb["window"]["core"]["days"],
                  "top": {k: [{"claim": c["claim"].replace("﻿", "").strip()[:110], "m": c["month"], "rel": c["relation"], "vis": c.get("visibility"), "target": (c.get("target") or "")[:90]} for c in v[:4]] for k, v in byk.items()},
                  "rejected": evb["result"].get("rejectedCounts")}
        bnds.append({
            "id": b["id"], "start": b["eraStart"], "prev": b["prevMonth"], "first": b["firstMonth"], "days": b.get("days"),
            "type": b.get("changeType"), "score": b.get("openingScore"), "margin": b.get("margin"), "openedBy": b.get("openedBy"),
            "comp": b.get("openingComponents"), "chips": b.get("chips"), "band": (b.get("band") or {}).get("months"),
            "thumbPrev": thumb(host, b["prevMonth"]), "thumbFirst": thumb(host, b["firstMonth"]), "events": ev,
        })
    # sampled strip: every Nth readable month so the strip has about 24 frames
    stepN = max(1, len(okMonths) // 24)
    strip = [m for i, m in enumerate(okMonths) if i % stepN == 0]
    for m in strip: thumb(host, m)
    lane = [{"key": l["key"], "kind": l["kind"], "claim": l["claim"], "runs": [{"first": r["first"], "last": r["last"], "n": r["sightings"], "held": r["held"], "returned": r["returned"]} for r in l["runs"]]} for l in lanes.get("lanes", [])]
    surv = [{"id": s["trackId"], "kind": s["kind"], "role": s.get("role"), "shades": s.get("shades"), "since": s.get("since"), "until": s.get("until"), "eras": s.get("eras"), "heirloom": s.get("heirloom"), "headline": s.get("headline"), "neutral": s.get("neutral")} for s in h.get("survival", [])]
    atlas[host] = {
        "host": host, "brandName": brand_name(h, host, ROOT), "step": h.get("step"), "thresholds": h.get("thresholds"), "weights": h.get("weights"), "window": h["brand"].get("window"),
        "reading": h["brand"].get("reading"), "ownerChange": h["brand"].get("ownerChange"), "prologue": h["brand"].get("prologue"), "archive": {k: (h.get("archive") or {}).get(k) for k in ["firstCapture", "monthsEverCaptured"]},
        "perMonthCaptures": (h.get("archive") or {}).get("perMonth"),
        "months": months, "eras": eras, "boundaries": bnds, "markers": h.get("markers"), "dna": h.get("dna"), "survival": surv,
        "cadence": h.get("cadence"), "quality": {k: h["quality"].get(k) for k in ["confirmation", "referenceAgreement", "headlines", "noBase", "excludedMonths", "partial"]},
        "strip": strip, "lanes": lane, "identityRename": cand.get("identityRename"),
        "ledger": ledger.get("providers"), "ingest": {k: ing.get(k) for k in ["months", "ok", "gaps", "durationMs", "estimateMs", "step", "from", "to"]},
        "next": h.get("next"), "lore": h.get("lore"),
    }
    print(host, "months", len(months), "eras", len(eras), "bnds", len(bnds), "strip", len(strip), "lanes", len(lane), file=sys.stderr)

with open(f"{OUT}/data.json", "w") as f: json.dump(atlas, f, ensure_ascii=False, separators=(",", ":"))
print("data.json bytes", os.path.getsize(f"{OUT}/data.json"), file=sys.stderr)
