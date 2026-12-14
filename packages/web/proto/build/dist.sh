#!/bin/sh
# The public site, alone, in packages/web/proto/dist/: only what docs/deploy.md lists under "What to publish".
# Never copies the local runner (serve.mjs, runner/, /api/), the checks, the build, the example brands or the JPEG cache.
# SITE_URL=https://example.com makes the share image addresses absolute (X and LinkedIn need that).
# ONLY=<host> packages one brand on its own: its book alone, no shelf and no other brand, opening on its recap.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
out="${DIST:-$here/dist}"; export DIST="$out"
[ -f "$here/shelf.json" ] || { echo "no shelf.json: run npm run brandlore:build first" >&2; exit 1; }
rm -rf "$out"; mkdir -p "$out/img" "$out/b"
cp "$here"/index.html "$here"/tone.js "$here"/mosaic.js "$here"/wall.js "$here"/spine.js "$here"/book3d.js "$here"/film.js "$here"/leaf.js "$here"/paper.js "$here"/reel.js "$here"/recap.js "$here"/shelf.json "$here"/hero.json "$out/"
cp -R "$here/vendor" "$here/assets" "$out/"
rm -rf "$out/assets/owner"   # working pictures, not the site
for f in "$here"/b/*.json; do case "$f" in *.example.json) ;; *) cp "$f" "$out/b/" ;; esac; done
for d in "$here"/img/*/; do
  h=$(basename "$d"); case "$h" in *.example) continue ;; esac
  [ -z "${ONLY:-}" ] || [ "$h" = "$ONLY" ] || continue
  mkdir -p "$out/img/$h"
  # WebP captures and SVG logos and specimens; a capture with no WebP keeps its JPEG
  for f in "$d"*; do
    case "$f" in
      *.jpg) [ -f "${f%.jpg}.webp" ] || cp "$f" "$out/img/$h/" ;;
      *) cp -R "$f" "$out/img/$h/" ;;
    esac
  done
done
# the owner's order for the public shelf, and the books kept off it; a one-brand package has no shelf to order
[ -n "${ONLY:-}" ] || node "$here/build/public-shelf.mjs" "$out" "${BL_DATA:-$here/../../../data}/public-shelf.txt"
if [ -n "${SITE_URL:-}" ]; then
  # the picture's address changes when the picture does: a chat keeps one it has seen under its old address
  ogv=$(shasum "$out/assets/og.png" | cut -c1-8)
  sed -i.bak "s#content=\"assets/og.png\"#content=\"${SITE_URL%/}/assets/og.png?v=$ogv\"#g" "$out/index.html" && rm "$out/index.html.bak"
fi
# the published page knows each book has its own share page (books/<host>/), so its share links point there
sed -i.bak 's#<meta name="theme-color"#<meta name="bl-share" content="books"><meta name="theme-color"#' "$out/index.html" && rm "$out/index.html.bak"
grep -q 'name="bl-share"' "$out/index.html" || { echo "could not mark the page for share links" >&2; exit 1; }
if [ -n "${ONLY:-}" ]; then
  [ -f "$out/b/$ONLY.json" ] || { echo "no book for $ONLY" >&2; exit 1; }
  find "$out/b" -name '*.json' ! -name "$ONLY.json" -delete
  ONLY="$ONLY" node -e 'const fs=require("fs"),f=process.argv[1],s=JSON.parse(fs.readFileSync(f,"utf8")).filter((r)=>r.host===process.env.ONLY);if(!s.length){console.error("not on the shelf: "+process.env.ONLY);process.exit(1)}fs.writeFileSync(f,JSON.stringify(s))' "$out/shelf.json"
  # the hero's file names every brand on this computer; a book sent on its own says nothing of the others
  ONLY="$ONLY" node -e 'const fs=require("fs"),[f,b]=process.argv.slice(1),r=(x)=>JSON.parse(fs.readFileSync(x,"utf8")),h=r(f),o={density:{}};for(const k of ["fossils","windows","gossip"])o[k]=(h[k]||[]).filter((x)=>x.host===process.env.ONLY);for(const [m,n] of Object.entries((r(b).d||{}).perMonth||{}))o.density[m.slice(0,4)]=(o.density[m.slice(0,4)]||0)+n;fs.writeFileSync(f,JSON.stringify(o))' "$out/hero.json" "$out/b/$ONLY.json"
  sed -i.bak "s#<meta name=\"bl-share\" content=\"books\">#<meta name=\"bl-share\" content=\"books\"><meta name=\"bl-only\" content=\"$ONLY\">#" "$out/index.html" && rm "$out/index.html.bak"
  grep -q 'name="bl-only"' "$out/index.html" || { echo "could not mark the page for one brand" >&2; exit 1; }
fi
# Until the credit and takedown review is done, the site asks search engines not to index it.
cat > "$out/vercel.json" <<'EOF'
{
  "cleanUrls": true,
  "headers": [
    { "source": "/(.*)", "headers": [{ "key": "X-Robots-Tag", "value": "noindex" }] },
    { "source": "/(vendor|assets|img)/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }] },
    { "source": "/(index.html|shelf.json|hero.json|b/.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=300" }] }
  ]
}
EOF
printf 'User-agent: *\nDisallow: /\n' > "$out/robots.txt"
# Nothing of the local runner may ship
if grep -rlE "serve\.mjs|ANTHROPIC_API_KEY=[^.…]" "$out" --include=*.json --include=*.js 2>/dev/null | grep -q .; then echo "runner or key text found in dist" >&2; exit 1; fi
[ ! -e "$out/runner" ] && [ ! -e "$out/serve.mjs" ] && [ ! -e "$out/api" ]
# each book's own share page and card, drawn by reel.js in a browser from the files above
node "$here/build/cards.mjs"
echo "dist: $(find "$out" -type f | wc -l | tr -d ' ') files, $(du -sh "$out" | cut -f1)"
