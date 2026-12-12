"""Deterministic insight templates over atlas/data.json. No model. Every number, colour, date and name comes from a field."""
import json, re, colorsys, math, base64, os
import os
HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
WORK = os.environ.get("BL_WORK", os.path.join(HERE, "..", "work"))
OUT = os.path.join(WORK, "atlas")
ROOT = os.environ.get("BL_DATA", os.path.join(REPO, "data"))
D = json.load(open(f"{OUT}/data.json"))
MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"]
def fm(m): y, mo = m.split("-"); return f"{MON[int(mo)-1]} {y}"
def rgb(hexs): n = int(hexs[1:7], 16); return ((n >> 16) & 255, (n >> 8) & 255, n & 255)
def rel_lum(hexs):
    def ch(c):
        c = c / 255; return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = rgb(hexs); return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b)
def contrast(a, b):
    if not a or not b: return None
    la, lb = rel_lum(a), rel_lum(b); hi, lo = max(la, lb), min(la, lb); return round((hi + 0.05) / (lo + 0.05), 2)
def hue_word(hexs):
    r, g, b = [x / 255 for x in rgb(hexs)]; h, l, s = colorsys.rgb_to_hls(r, g, b); h *= 360
    if l > 0.94: return "white"
    if l < 0.08: return "black"
    if l < 0.15: return "near-black"
    if s < 0.15: return "grey"
    for lim, w in [(15, "red"), (40, "orange"), (65, "yellow"), (160, "green"), (190, "teal"), (225, "blue"), (262, "indigo"), (290, "purple"), (340, "pink"), (361, "red")]:
        if h < lim: break
    if l < 0.15: return "near-black"
    if l < 0.22: return "dark " + w
    if s < 0.35: return "slate" if w in ("blue", "indigo", "teal") else "muted " + w
    if w in ("red", "orange") and l > 0.72: return "peach"
    if w == "red" and l > 0.6: return "coral"
    return w
def face_name(raw):
    t = str(raw or "").strip().lstrip("_")
    t = re.sub(r"_[0-9a-f]{5,}$", "", t)
    t = re.sub(r"(?i)(font|-var|variable| vf)$", "", t).strip(" -_")
    t = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", t)
    t = t.replace("-", " ").replace("_", " ").strip()
    return t[:1].upper() + t[1:] if t else t
ALIAS = {"sohne": "Söhne", "söhne": "Söhne"}
def face_clean(t):
    t = face_name(t)
    t = re.sub(r"\s+SSm\s+[AB]$", "", t)
    t = re.sub(r"\s+(UI|Variable|Var|VF)$", "", t)
    return ALIAS.get(t.lower(), t)
def family(chip_value):
    return face_clean(re.split(r"\s+\(", str(chip_value))[0].strip())
def art(word): return ("an " if word[:1].lower() in "aeiou" else "a ") + word
def fold_doubled(t):
    t = re.sub(r"\s+", " ", (t or "")).strip()
    w = t.split(" ")
    for k in (4, 3, 2):
        if len(w) % k == 0 and len(w) >= k:
            n = len(w) // k
            if all(w[i * n:(i + 1) * n] == w[:n] for i in range(k)): return " ".join(w[:n])
    for sep in ["", " "]:
        n = len(t)
        for k in range(1, n // 2 + 1):
            a = t[:k]
            if sep == " " and n == 2 * k + 1 and t[k] == " " and t[k+1:] == a: return a
            if sep == "" and n == 2 * k and t[k:] == a: return a
    return t
def clean_head(B, t):
    t = fold_doubled(t)
    nm = (B.get("brandName") or "").strip()
    if nm and t.startswith(nm + " ") and len(t) > len(nm) + 1 and t[len(nm) + 1].isupper(): t = t[len(nm) + 1:]
    return t
def same_or_extends(a, b):
    a, b = (a or "").lower().rstrip(". "), (b or "").lower().rstrip(". ")
    return a == b or a.startswith(b + ".") or a.startswith(b + " ") or b.startswith(a + ".") or b.startswith(a + " ")
def head_runs(B):
    runs = []
    for m in B["months"]:
        h = clean_head(B, m.get("head"))
        if not h: continue
        if runs and same_or_extends(runs[-1]["h"], h): runs[-1]["to"] = m["m"]; runs[-1]["n"] += 1
        else: runs.append({"h": h, "from": m["m"], "to": m["m"], "n": 1})
    return runs
def head_at(B, month):
    for m in B["months"]:
        if m["m"] == month: return clean_head(B, m.get("head"))
    return None

for host, B in D.items():
    name = B["brandName"] or host
    ins = []
    # 1. rebrand story per boundary (colours from era representatives, so stories and era cards agree)
    eras = B["eras"]; eidx = {e["start"]: i for i, e in enumerate(eras)}
    for b in B["boundaries"]:
        i = eidx.get(b["start"]);
        if i is None or i == 0: continue
        cur, prv = eras[i], eras[i - 1]; prv2 = eras[i - 2] if i >= 2 else None
        parts = []
        for c in b.get("chips") or []:
            if c["component"] == "type": parts.append(f"swapped {family(c.get('before'))} for {family(c.get('after'))}")
        sb, sa, tb, ta = prv["colors"].get("surface"), cur["colors"].get("surface"), prv["colors"].get("text"), cur["colors"].get("text")
        swapped_page = sb and sa and sb != sa and rel_lum(sa) < 0.05 <= rel_lum(sb)
        back_light = sb and sa and sb != sa and rel_lum(sb) < 0.05 <= rel_lum(sa)
        if swapped_page: parts.append(f"switched its page to {hue_word(sa)} {sa} with {hue_word(ta)} {ta} text")
        elif back_light: parts.append(f"went back to a {hue_word(sa)} page ({sa}) with {hue_word(ta)} {ta} text")
        for role, label in [("primary", "primary colour"), ("cta", "main button colour"), ("accent", "accent")]:
            bef, aft = prv["colors"].get(role), cur["colors"].get(role)
            if not bef or not aft or bef == aft: continue
            if role == "accent" and aft == cur["colors"].get("primary"):
                parts.append(f"let its accent merge into its {hue_word(aft)} primary {aft}"); continue
            if prv2 and prv2["colors"].get(role) == aft:
                parts.append(f"dropped the {hue_word(bef)} {label} {bef} and returned to {hue_word(aft)} {aft}"); continue
            parts.append(f"moved its {label} from {hue_word(bef)} {bef} to {hue_word(aft)} {aft}")
        rb, ra = prv.get("radPx"), cur.get("radPx")
        sh_ok = ((cur.get("spread") or {}).get("radius") or {}).get("share", 0) > 0.5 and ((prv.get("spread") or {}).get("radius") or {}).get("share", 0) > 0.5
        if rb is not None and ra is not None and abs(ra - rb) >= 8 and sh_ok: parts.append(f"changed corner radius from {rb:g} to {ra:g} px")
        hb, ha = head_at(B, b["prev"]), head_at(B, b["first"])
        headline = f"the headline changed from “{hb}” to “{ha}”" if hb and ha and not same_or_extends(hb, ha) else None
        if not parts and not headline: continue
        body = ", ".join(parts[:-1]) + (" and " if len(parts) > 1 else "") + (parts[-1] if parts else "")
        text = f"In {fm(b['start'])}, {name} {body}" if parts else f"In {fm(b['start'])}, {name}’s look changed"
        if headline: text += (", while " if parts else "; ") + headline
        text = text if re.search(r"[.!?]”$", text) else text + "."
        ins.append({"kind": "rebrand story", "at": b["start"], "text": text, "from": "eras[] representative colours · boundaries[].chips (type) · copy.json headlines"})
    # 2. positioning: headline runs of 2+ samples, plus the latest
    runs = head_runs(B)
    quoted = {(head_at(B, b["prev"]) or "").lower() for b in B["boundaries"]} | {(head_at(B, b["first"]) or "").lower() for b in B["boundaries"]}
    keep0 = [r for r in runs if r["n"] >= 3 or r["h"].lower() in quoted]
    keep = []
    for r in keep0:
        if keep and same_or_extends(keep[-1]["h"], r["h"]): continue
        keep.append(r)
    if len(keep) >= 2:
        seq = " → ".join(f"“{r['h'][:60]}{'…' if len(r['h']) > 60 else ''}” ({r['from'][:4]})" for r in keep)
        ins.append({"kind": "positioning", "at": keep[-1]["from"], "text": f"{name}’s homepage headline path: {seq}.", "from": "copy.json headline runs (repeats folded)"})
    # 3. what survived: heirloom tracks that are not neutral
    for t in B.get("survival") or []:
        if not t.get("heirloom") or t.get("neutral"): continue
        n, of = t["eras"]["n"], t["eras"]["of"]
        lastTok = max((m["m"] for m in B["months"] if m.get("tok") in ("measured", "reused")), default=None)
        opener = f"Since {fm(t['since'])}" if (t.get("until") or "") >= (lastTok or "") else f"From {fm(t['since'])} to {fm(t['until'])}"
        if t["kind"] == "colour" and t.get("shades"):
            sh = t["shades"]; first, last = sh[0]["hex"], sh[-1]["hex"]
            role = t.get("role") or "colour"
            shades = {x["hex"].upper() for x in sh}
            def near(a): return any(sum(abs(p - q) for p, q in zip(rgb(a), rgb(x))) < 24 for x in shades)
            era_hits = sum(1 for e in B["eras"] if e["colors"].get(role) and near(e["colors"][role]))
            if era_hits < 2: continue
            if len(sh) == 1: verb = f"has kept {art(hue_word(first))} {role} ({first})"
            else:
                d = rel_lum(last) - rel_lum(first)
                how = "deepened" if d < -0.02 else "lightened" if d > 0.02 else "refined"
                steps = ", then ".join(f"{s2['hex']} in {fm(s2['from'])}" for s2 in sh[1:])
                verb = f"has kept {art(hue_word(first))} {role} but {how} it: {first}, then {steps}"
            ins.append({"kind": "what survived", "at": t["since"], "text": f"{opener}, {name} {verb.replace('has kept', 'kept') if opener.startswith('From') else verb}, across {n} of its {of} eras.", "from": "survival[] heirloom tracks, checked against era colours"})
        elif t["kind"] == "face":
            slug = re.sub(r"-\d{4}-\d{2}$", "", t["id"].split("heading-")[-1].split("body-")[-1])
            hits = [m for m in B["months"] if m.get("hd") and m.get("hdk") and (m["hdk"] == slug or m["hdk"].startswith(slug))]
            if hits:
                fam = face_clean(hits[-1]["hd"]); since = min(t["since"], hits[0]["m"])
                ins.append({"kind": "what survived", "at": since, "text": f"Since {fm(since)}, {name} has kept {fam} for headings, across {n} of its {of} eras.", "from": "survival[] heirloom tracks · months[].faces"})
    # 4. cadence
    cad = B.get("cadence") or {}; iv = cad.get("intervals") or []; br = cad.get("breaks") or []
    if len(br) >= 2:
        if min(iv) >= 24:
            lo, hi = min(iv) / 12, max(iv) / 12
            rng = f"{round(lo)} to {round(hi)} years" if round(lo) != round(hi) else f"{round(lo)} years"
            rng = rng if round(lo) != round(hi) else "about every " + rng
            lead = f"{name} has changed its look {rng if rng.startswith('about') else 'every ' + rng} ({', '.join(str(x) for x in iv)} months apart)"
        else:
            srt = sorted(iv); med = srt[len(srt) // 2] if len(srt) % 2 else (srt[len(srt) // 2 - 1] + srt[len(srt) // 2]) / 2
            lead = f"{name} has changed its look {len(br)} times; the gaps ranged from {min(iv)} to {max(iv)} months (median {med:g})"
        ins.append({"kind": "cadence", "at": br[-1], "text": f"{lead}. The last change was {cad.get('monthsSinceLastBreak')} months ago, in {fm(br[-1])}.", "from": "cadence.intervals · breaks"})
    elif len(br) == 1:
        ins.append({"kind": "cadence", "at": br[0], "text": f"{name} has changed its look once so far, in {fm(br[0])}, {cad.get('monthsSinceLastBreak')} months ago.", "from": "cadence.breaks"})
    B["insights"] = ins
    for m in B["months"]:
        if m.get("head"): m["head"] = clean_head(B, m["head"])
    # contrast per era (computed here, compared with the pipeline's)
    for e in B["eras"]:
        c = e["colors"]; e["contrastCalc"] = {"text": contrast(c.get("text"), c.get("surface")), "cta": contrast(c.get("cta"), c.get("surface"))}
    # logo runs
    runsL = []
    for m in B["months"]:
        lg = m.get("logo") or {}
        if not lg: continue
        key = lg.get("hash") if lg.get("captured") else None
        if runsL and runsL[-1]["hash"] == key: runsL[-1]["to"] = m["m"]
        else: runsL.append({"hash": key, "file": lg.get("file"), "from": m["m"], "to": m["m"]})
    merged = []
    for j, r in enumerate(runsL):
        if 0 < j < len(runsL) - 1 and r["from"] == r["to"] and runsL[j - 1]["hash"] == runsL[j + 1]["hash"] and runsL[j - 1]["hash"]:
            continue
        if merged and merged[-1]["hash"] == r["hash"]: merged[-1]["to"] = r["to"]; continue
        merged.append(r)
    runsL = merged
    for r in runsL:
        r["uri"] = None
        if r["hash"] and r["file"]:
            pth = f"{ROOT}/{host}/extract/brandlore/{r['file']}"
            if os.path.exists(pth) and os.path.getsize(pth) < 80000:
                mime = "image/svg+xml" if pth.endswith(".svg") else "image/png"
                r["uri"] = f"data:{mime};base64," + base64.b64encode(open(pth, "rb").read()).decode()
    B["logoRuns"] = runsL
    # headline size series
    B["heroSeries"] = [[m["m"], m["heroPx"], m.get("tok") == "reused"] for m in B["months"] if m.get("heroPx")]
    for e in B["eras"]:
        vals = sorted(m["heroPx"] for m in B["months"] if m.get("era") == e["start"] and m.get("tok") == "measured" and m.get("heroPx"))
        e["heroMed"] = (vals[len(vals) // 2] if len(vals) % 2 else (vals[len(vals) // 2 - 1] + vals[len(vals) // 2]) / 2) if vals else None
        e["heroRange"] = [vals[0], vals[-1]] if vals else None
        sp = e.get("spread") or {}
        e["uncertain"] = {"text": (sp.get("text") or {}).get("share", 1) <= 0.5 or (e.get("textSource") or {}).get("rule") == "style_pass",
                          "cta": (sp.get("cta") or {}).get("share", 1) <= 0.5, "surface": (sp.get("surface") or {}).get("share", 1) <= 0.5,
                          "radius": (sp.get("radius") or {}).get("share", 1) <= 0.5}
        pc = e.get("plateCta")
        if pc and pc.get("backgroundColor") and pc.get("color"):
            def css2hex(v):
                mm = re.match(r"rgba?\((\d+),\s*(\d+),\s*(\d+)", v or "")
                return "#%02X%02X%02X" % tuple(int(x) for x in mm.groups()) if mm else None
            bgx, fgx = css2hex(pc["backgroundColor"]), css2hex(pc["color"])
            pc["reliable"] = bool(bgx and fgx and contrast(bgx, fgx) >= 3)

# cross-brand early signal: latest era vs the one before, hero size
cross = []
for host, B in D.items():
    ser = B.get("heroSeries") or []
    if len(ser) >= 2:
        pk = max(ser, key=lambda x: x[1]); last = ser[-1]
        prev_year = [x for x in ser if x[0] <= f"{int(last[0][:4]) - 1}{last[0][4:]}"]
        ya = prev_year[-1] if prev_year else ser[0]
        cross.append({"host": host, "name": B["brandName"], "peakPx": round(pk[1]), "peakAt": pk[0], "lastPx": round(last[1]), "lastAt": last[0], "yearAgoPx": round(ya[1]), "yearAgoAt": ya[0]})
def latest_headline(B):
    runs = head_runs(B); last = next((m for m in reversed(B["months"]) if m.get("cap") == "ok"), None)
    if not runs or not last or not last.get("head") or runs[-1]["n"] < 2: return None
    return runs[-1]
D["_cross"] = {"heroSize": cross, "latestHeadlines": [{"host": h, "name": B["brandName"], "headline": (latest_headline(B) or {}).get("h"), "since": (latest_headline(B) or {}).get("from")} for h, B in D.items() if not h.startswith("_")]}
json.dump(D, open(f"{OUT}/data.json", "w"), ensure_ascii=False, separators=(",", ":"))
for host, B in D.items():
    if host.startswith("_"): continue
    print("\n##", host)
    for i in B["insights"]: print(" -", i["kind"], "|", i["text"])
    print("  contrast", [(e["start"], e["contrastCalc"], e.get("contrast")) for e in B["eras"]])
    print("  logos", [(r["from"], r["to"], bool(r["uri"])) for r in B["logoRuns"]])
print("\ncross", json.dumps(D["_cross"], ensure_ascii=False)[:900])
