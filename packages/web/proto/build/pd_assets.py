"""Fetch the public-domain woodcuts the Chronicle uses, crop them, and write ink masks (alpha-only PNGs that CSS fills with the ink)
plus assets/pd/manifest.json and CREDITS.md. Sources are CC0 or public domain; every asset carries its credit. Network: the Met API and
Wikimedia Commons, paced at 1 request per second. Rerun skips files already present."""
import io, json, os, time, urllib.request
from PIL import Image, ImageOps
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.abspath(os.path.join(HERE, "..", "assets", "pd"))
UA = {"User-Agent": "BrandLorePrototype/0.1 (public-domain asset credits)"}
# crop boxes are fractions of the full image (left, top, right, bottom); lo/hi set the ink threshold (luminance 0..1)
ASSETS = [
    {"id": "herald", "met": 760028, "crop": (0.012, 0.10, 0.185, 0.43), "width": 520, "lo": 0.18, "hi": 0.72, "use": "Cover story banner, the herald facing right"},
    {"id": "herald-left", "met": 754965, "crop": (0.805, 0.095, 0.985, 0.42), "width": 520, "lo": 0.18, "hi": 0.72, "use": "Cover story banner, the herald facing left"},
    {"id": "maximilian", "met": 431135, "crop": (0.035, 0.03, 0.965, 0.975), "width": 640, "lo": 0.14, "hi": 0.70, "use": "Home hero, right: a mounted knight facing the centre"},
    {"id": "cranach-knight", "met": 625281, "crop": (0.03, 0.025, 0.97, 0.975), "width": 640, "lo": 0.14, "hi": 0.70, "use": "Home hero, left: a mounted knight facing the centre"},
    {"id": "tournament", "met": 388370, "crop": (0.02, 0.02, 0.98, 0.98), "width": 760, "lo": 0.14, "hi": 0.72, "use": "Section head: the chronicle of changes"},
    {"id": "tilt", "met": 625289, "crop": (0.02, 0.03, 0.98, 0.97), "width": 900, "lo": 0.14, "hi": 0.70, "use": "Section head: the time machine"},
    {"id": "heroes", "met": 430742, "crop": (0.03, 0.02, 0.97, 0.98), "width": 640, "lo": 0.14, "hi": 0.70, "use": "Section head: the arms and the blazon"},
    {"id": "arms", "met": 396910, "crop": (0.02, 0.07, 0.98, 0.98), "width": 640, "lo": 0.16, "hi": 0.74, "use": "Cover of an issue, the house's arms"},
    {"id": "device", "commons": "File:Wynkyn_de_Worde_printer_device_(before_ca_1520).jpg", "crop": (0.215, 0.205, 0.815, 0.77), "width": 520, "lo": 0.20, "hi": 0.62, "use": "Colophon: the printer's device"},
]
def get(url):
    time.sleep(1)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r: return r.read()
def met(oid):
    d = json.loads(get(f"https://collectionapi.metmuseum.org/public/collection/v1/objects/{oid}"))
    assert d.get("isPublicDomain"), f"Met {oid} is not public domain"
    return {"title": d["title"], "artist": d.get("artistDisplayName") or "Anonymous", "date": d.get("objectDate", ""), "institution": "The Metropolitan Museum of Art",
            "licence": "CC0 1.0 (Met Open Access)", "url": d.get("objectURL") or f"https://www.metmuseum.org/art/collection/search/{oid}", "image": d["primaryImage"]}
def commons(title):
    q = json.loads(get("https://commons.wikimedia.org/w/api.php?action=query&format=json&prop=imageinfo&iiprop=url|extmetadata&titles=" + urllib.parse.quote(title)))
    ii = list(q["query"]["pages"].values())[0]["imageinfo"][0]; md = ii["extmetadata"]
    return {"title": "Printer's device of Wynkyn de Worde", "artist": "Wynkyn de Worde (printer)", "date": "before c.1520", "institution": "British Library, via Wikimedia Commons",
            "licence": md.get("LicenseShortName", {}).get("value", "see file page"), "url": ii["descriptionurl"], "image": ii["url"]}
import urllib.parse
def ink_mask(img, lo, hi):
    g = ImageOps.grayscale(img); lut = [max(0, min(255, round((hi - v / 255) / (hi - lo) * 255))) for v in range(256)]
    a = g.point(lut).point(lambda v: (v // 32) * 36 if v < 224 else 255)  # 8 ink levels: woodcut tone, small files
    return Image.merge("LA", (Image.new("L", a.size, 0), a))  # black ink, alpha from darkness
manifest = []
for a in ASSETS:
    dst = os.path.join(OUT, f"{a['id']}.png")
    if "met" in a: meta = met(a["met"])
    elif "commons" in a: meta = commons(a["commons"])
    else: meta = {**a["nga"], "institution": "National Gallery of Art, Washington", "licence": "CC0 1.0 (NGA Open Access)"}
    if not os.path.exists(dst):
        img = Image.open(io.BytesIO(get(meta["image"]))).convert("RGB"); W, H = img.size; l, t, r, b = a["crop"]
        img = img.crop((round(l * W), round(t * H), round(r * W), round(b * H))); img.thumbnail((a["width"], a["width"] * 4), Image.LANCZOS)
        ink_mask(img, a["lo"], a["hi"]).save(dst, optimize=True)
    w, h = Image.open(dst).size
    manifest.append({"id": a["id"], "file": f"assets/pd/{a['id']}.png", "size": [w, h], "use": a["use"], **{k: meta[k] for k in ["title", "artist", "date", "institution", "licence", "url"]}, "checked": time.strftime("%Y-%m-%d")})
    print(a["id"], w, h, os.path.getsize(dst) // 1024, "KB", meta["licence"])
json.dump(manifest, open(os.path.join(OUT, "manifest.json"), "w"), indent=1, ensure_ascii=False)
with open(os.path.join(OUT, "CREDITS.md"), "w") as f:
    f.write("# Illustration credits\n\nEvery illustration in the Chronicle is a public-domain or CC0 work, cropped and printed in one ink by `build/pd_assets.py`. Illustrations are decoration and never carry data.\n\n")
    for m in manifest: f.write(f"- **{m['id']}**: {m['artist']}, *{m['title']}*, {m['date']}. {m['institution']}. {m['licence']}. {m['url']} (checked {m['checked']}). Used for: {m['use']}.\n")
