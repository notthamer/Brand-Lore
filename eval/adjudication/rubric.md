# Adjudication rubric: motion and icons (version 2)

Taste, raw Dembrandt and our extractor all make claims about a page's motion and icons. None of them is ground truth. This rubric decides, for one cell at a time, what the page actually does, from the page's own files. It was written before any judge saw a cell and is not revised after seeing results; any later change bumps the version, is logged in `DECISIONS.md`, and marks every number that depends on it as post-hoc.

The cells, their questions and the tolerances come from `packages/core/src/extract/compare-motion.ts` (`signatureCells`, `PATTERN_QUESTIONS`, `FIELD_QUESTIONS`, `SIGNATURE_TOLERANCES`). `brandlore bench motion-icons` writes the queue to `data/eval/adjudication-queue.motion-icons.json`.

Version 2 (2026-10-31): the sticky-header deciding evidence changed from "top within 4 px of the viewport top" to "holds one position in the top 15% of the viewport", matching the extractor's corrected definition (a floating nav held below the edge is sticky). Changed before any judge saw a cell; sticky_header numbers on the ten months are marked post-hoc because the change was prompted by one of them.

## Who sees what

- Judges get one month's evidence files and one question per cell. They never see any provider's claim, any provider's name, whether the cell is a disagreement or a seeded agreement, or another judge's answer.
- Every cell where providers disagree is queued, plus a seeded 10% of the cells where they agree (seed recorded in the queue file). Cells no provider claims are not queued.
- Two judges answer each cell independently.

## Allowed evidence

Only these, all from the month's own snapshot (the same Wayback capture Taste crawled), with no archive or live-site traffic:

| Evidence | Cite as `file` | How a citation is checked |
| --- | --- | --- |
| The saved page | `page.html` | the `quote` must appear in the file (whitespace collapsed) |
| Saved stylesheets | `styles/<n>.css` | the `quote` must appear in that file |
| Dembrandt's raw output | `dembrandt.json` (the month's `raw/brandlore/<month>.json`) | the `quote` must appear in the file |
| Hero and full-page screenshots | `hero.png`, `full.jpg` | a `region` is required ("top 80 px, full width"); not machine-checked |
| A local probe of the saved bundle (scroll, hover the CTA, read computed styles) | the file the probe opened, plus `probe: {script, output}` | the `quote` must appear in the recorded `output` |

Anything else (a provider's normalised output, Taste's raw result, memory of the site, another month) is not evidence. A verdict citing it is rejected.

## Questions, deciding evidence and answers

One question per field. The deciding evidence is what settles the question; supporting evidence can be cited but cannot overrule it.

### Patterns (`pattern:<name>`, answer `present` or `absent`)

| Cell | Question | Deciding evidence |
| --- | --- | --- |
| `pattern:hover_transform` | Does any link, button or card move, rotate or resize (a CSS transform) when the pointer hovers over it? | A `:hover` (or `:focus-visible` paired with hover) rule setting a non-identity `transform`, `translate`, `scale` or `rotate` on a selector that matches an element in `page.html`; or a probe hover that changes the computed transform. |
| `pattern:hover_lift` | Does any button or card rise when hovered (moves up, or gains a larger shadow)? | A `:hover` rule with a negative translateY or a larger `box-shadow` than the rest state, on a selector present in `page.html`; or a probe hover showing it. |
| `pattern:marquee` | Does a row of content (logos, text) scroll sideways continuously on its own, with no user input? | A `<marquee>`; or a used `@keyframes` translating X by about 50% or 100% with `infinite` and `linear`; or two probe samples of the same row 250 ms apart with a horizontal shift. |
| `pattern:tab_switching` | Is there a set of at least two tabs that switches the content shown with them? | `role="tablist"` with two or more `role="tab"` and `aria-selected` in `page.html`; or a probe click that swaps a panel. |
| `pattern:accordion` | Outside the navigation, is there a list of sections that expand and collapse when their heading is clicked? | Two or more `details > summary`, or three or more `aria-expanded` controls with `aria-controls`, outside `nav`/header menus. |
| `pattern:video_background` | Does a muted video play on its own behind or as part of the first screen? | A `<video autoplay muted>` larger than 48 px within the first viewport of `page.html`, confirmed on `hero.png`. |
| `pattern:carousel` | Is there a slider or carousel of at least three slides arranged sideways? | A track with three or more children overflowing it horizontally (probe), or carousel/slide roles with three or more slides in `page.html`. |
| `pattern:sticky_header` | Does the page header stay pinned to the top of the window while the page scrolls down? | A probe scroll past 1.5 viewports with the header holding one position (within 4 px) in the top 15% of the viewport at two or more steps; a floating header held a few px below the edge counts. Without a probe: the header element's computed `position` from a rule in `styles/` that matches it in `page.html`. A header whose own rule says `position: relative` or `static` with no later sticky/fixed rule is `absent`, whatever any provider says. |
| `pattern:scroll_reveal` | Do at least three elements appear (fade or slide in) as they scroll into view? | A probe scroll showing three or more hidden-to-visible changes; or three or more reveal markers (`data-aos`, `wow`, `data-sr`, `data-scroll`, `in-view`) or `animation-timeline: view()` on elements present in `page.html`. |
| `pattern:parallax` | While scrolling, does a background or layer move at a different speed from the page (not on a timer)? | A probe scroll showing an 8 px or larger translate change across steps that does not also change on a timer; or `background-attachment: fixed`, a scroll timeline on a transform, or `data-speed`/`data-parallax` on present elements. |

### Durations and easing

| Cell | Question | Deciding evidence | Answer |
| --- | --- | --- | --- |
| `duration:typical` | When the pointer hovers the main links and buttons, how long do their transitions take, in milliseconds (the typical value)? | The `transition` (or `transition-duration`) on the rules matching the header links and the primary CTA in `page.html`; the median of those. | a number in ms; a claim is right within ±50 ms |
| `easing:family` | Which timing function do most of the page's transitions use: ease, linear, ease-in, ease-out, ease-in-out, spring (overshoots), custom, or steps? | The timing functions written in `transition` declarations across `styles/` and inline `<style>`, counted per declaration; classify a cubic-bezier with the shared parser (`parseEasing`) and say so. An unwritten timing function is not counted. | one family |
| `easing:curve` | What are the four cubic-bezier control points of the commonest transition timing function? | As for the family; keywords use their CSS curves. | `"x1,y1,x2,y2"`; right within 0.05 per point |
| `keyframe:<name>` | Is a @keyframes rule named `<name>` declared in the page's CSS? | `@keyframes <name>` in `styles/` or an inline `<style>` in `page.html`, case-sensitive. | `present` or `absent` |

### Icons

| Cell | Question | Deciding evidence | Answer |
| --- | --- | --- | --- |
| `icon-style:<hash>` | What is the style of the icon family that contains the glyph with geometry hash `<hash>`? | Find the glyph in `page.html` by `svgGeometryHash` (or the queue's `firstPath`); the family is the glyphs that share its format, grid and role on the page. Paint from attributes, inline style, inherited `<g>`/`<svg>` paint and matching CSS. Outline: stroked, no fill. Filled: filled, one colour. Duotone: two colours or one colour at two opacities. Multicolour: three or more colours or a gradient. Mixed: the family mixes outline and filled glyphs. Illustrative: multicolour with eight or more painted shapes, drawn as a picture. | one of outline, filled, duotone, multicolour, mixed, illustrative |
| `icon-size:<hash>` | At what size in px is the icon family containing the glyph with geometry hash `<hash>` usually rendered? | A probe reading of the rendered box; else the `width`/`height` attributes or the CSS size of the glyph's element. | a number in px; a claim is right when one of its sizes is within ±2 px |
| `icon-format` | With which formats does the page draw its icons: inline SVG or SVG sprite (`svg`), icon font (`icon-font`), raster image or video poster (`raster`)? | Icon-sized (48 px or less) elements in `page.html`: `<svg>` and `<use>` for svg; elements drawn with an icon font in the DOM or through `::before`/`::after` content for icon-font (a font only declared by `@font-face` does not count); small `<img>` and video posters for raster. Logos, avatars, illustrations and archive furniture are not icons. | comma list in that vocabulary, sorted, or `none` |
| `icon-family-count` | How many distinct icon families does the page use (sets of icons that share format, style and grid)? | The same candidates as `icon-format`, grouped. | an integer, right only when equal |

## Verdict format

One file per month, `eval/adjudication/<host>-<month>.json`, keyed by the hash of the evidence files so it survives provider changes and goes stale when the evidence changes:

```json
{
  "host": "example.com",
  "month": "2020-01",
  "snapshotHash": "<snapshotHash(snapshots/<month>)>",
  "rubricVersion": 1,
  "cells": {
    "pattern:sticky_header": {
      "status": "decided",
      "answer": "absent",
      "judges": [
        { "judge": "j1", "answer": "absent", "evidence": [ { "file": "styles/3.css", "selector": ".site-header", "quote": ".site-header{position:relative" } ] },
        { "judge": "j2", "answer": "absent", "evidence": [ { "file": "page.html", "selector": "header.site-header", "probe": { "script": "scroll 0..3 viewports, read header top", "output": "steps 0,900,1800: top 0,-900,-1800" }, "quote": "top 0,-900,-1800" } ] }
      ],
      "human": { "answer": "absent", "agree": true }
    }
  }
}
```

- `answer` uses the answer type in the tables above. A judge who cannot settle the question answers `undecidable`.
- Every judge cites at least one piece of evidence with `file` and `selector`, and a verbatim `quote` (or a `region` for a screenshot). `brandlore bench motion-icons` re-checks every quote against the files; a cell with a quote that is not found is counted as undecidable and listed, never scored.

## Splits

- Both judges agree: `status: "decided"` with that answer.
- They disagree (numbers outside the field's tolerance count as disagreeing): a third judge answers blind. Two of three agreeing decides the cell.
- Still split, or two judges `undecidable`: `status: "undecidable"`, the cell goes to the human queue. Undecidable cells are kept and counted in every report; they are never dropped and never scored as right or wrong for anyone.

## Human spot-check

- The queue marks a seeded sample of max(15, 20%) of queued cells (`humanSample: true`). The user answers them blind, with the same question and evidence, before reading any judge's answer, and records `human: {answer, agree}` on the cell.
- A field whose human agreement is below 85% reports only the Taste comparison (its adjudicated rows are suppressed in `bench-motion-icons.json`) until this rubric is revised.

## Scoring

- A provider's claim is right when it agrees with the decided answer within the field's tolerance; a provider with no claim on a cell abstains, which counts as not right (coverage is reported beside every rate).
- "Better" means more adjudicated-right cells with the month-level bootstrap interval of the paired difference excluding zero; otherwise "not distinguishable". McNemar's exact test on the same paired cells is reported beside it.
- Pooled numbers are shown with and without months whose extraction was reused from another month.
- These are development brands, not a benchmark, and every report says so.
