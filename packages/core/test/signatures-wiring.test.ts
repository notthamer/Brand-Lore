import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The builders are stubs in WP0; here they are stand-ins, so the wiring is tested apart from what they compute.
vi.mock("../src/extract/motion.js", async (orig) => ({ ...(await orig<typeof import("../src/extract/motion.js")>()), motionSignature: vi.fn(() => undefined) }));
vi.mock("../src/extract/icons.js", async (orig) => ({ ...(await orig<typeof import("../src/extract/icons.js")>()), iconSignature: vi.fn(() => undefined) }));
const { motionSignature } = await import("../src/extract/motion.js");
const { iconSignature } = await import("../src/extract/icons.js");
const { assembleBrand, captureHints, captureProbes, pickedAttempt, readSnapshotInputs } = await import("../src/providers/brandlore/assemble.js");
type DembrandtResult = import("../src/providers/brandlore/dembrandt.js").DembrandtResult;
type MotionSignature = import("../src/extract/signatures.js").MotionSignature;
type IconSignature = import("../src/extract/signatures.js").IconSignature;
type MotionProbe = import("../src/ingest/types.js").MotionProbe;
type IconProbe = import("../src/ingest/types.js").IconProbe;
type CaptureMeta = import("../src/providers/brandlore/assemble.js").CaptureMeta;

const DEM: DembrandtResult = {
  meta: { dembrandtVersion: "0.39.2", schemaVersion: "1.19.0" },
  colors: { semantic: { background: "#FFFFFF", text: "#202020" }, palette: [{ normalized: "#ffffff", count: 50 }, { normalized: "#202020", count: 30 }, { normalized: "#3366cc", count: 10 }] },
  typography: { styles: [{ context: "heading-1", family: "Inter", size: "48px", weight: 600, count: 3 }, { context: "body", family: "Inter", size: "16px", weight: 400, count: 20 }] },
  logo: { markup: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>', inline: true },
};

const motionProbe = (tag: string): MotionProbe => ({
  version: 1, reducedMotion: true, viewport: { width: 1440, height: 900 }, scrollHeight: 4000, steps: [0, 700, 1400], timeDriven: [], header: null,
  scrollTranslates: [], hiddenBelowFold: 0, revealedOnScroll: 0, videos: [], tabs: { tablists: 0, visibleTabs: 0, selected: 0 }, tracks: [{ tag, children: 4, overflowing: 2, scrollWidth: 2000, clientWidth: 1000, top: 900 }],
});
const iconProbe: IconProbe = { version: 1, svgTotal: 1, svgs: [{ index: 0, width: 16, height: 16, visible: true, firstPath: "M0 0", fills: ["none"], strokes: ["rgb(0, 0, 0)"], strokeWidth: 1.5, color: "rgb(0, 0, 0)", inHeader: false, inLink: true }], images: [], posters: [], fontGlyphs: [] };

let dir: string;
beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), "brandlore-wiring-")); vi.mocked(motionSignature).mockReset(); vi.mocked(iconSignature).mockReset(); });
afterEach(async () => { await rm(dir, { recursive: true, force: true }); });

async function writeMonth(meta: unknown) {
  await mkdir(join(dir, "styles"), { recursive: true });
  await writeFile(join(dir, "meta.json"), JSON.stringify(meta));
  await writeFile(join(dir, "page.html"), "<html><body><header>h</header><style>.a{transition:color .2s}</style></body></html>");
  await writeFile(join(dir, "styles", "index.json"), JSON.stringify([{ file: "0.css", url: "https://web.archive.org/web/2020cs_/https://example.test/site.css" }, { file: "1.css", url: "https://web.archive.org/_static/css/banner.css" }]));
  await writeFile(join(dir, "styles", "0.css"), ".b{transition:opacity 150ms ease-out}");
  await writeFile(join(dir, "styles", "1.css"), ".wb{color:red}");
}

describe("pickedAttempt and captureProbes: the probes come from the render that passed", () => {
  const meta: CaptureMeta & { attempts: NonNullable<CaptureMeta["attempts"]> } = {
    viewport: { width: 1440, height: 900 },
    picked: { timestamp: "20200115000000" },
    attempts: [
      { timestamp: "20200115000000", result: "broken", facts: { motionProbe: motionProbe("broken"), buttonRadii: { small: 1 } } },
      { timestamp: "20200115000000", result: "ok", facts: { motionProbe: motionProbe("picked"), iconProbe, buttonRadii: { full: 1 } } },
    ],
  };
  it("hints and probes read the same attempt", async () => {
    await writeMonth(meta);
    expect(pickedAttempt(meta)).toBe(meta.attempts[1]);
    expect((await captureProbes(dir)).motion?.tracks[0].tag).toBe("picked");
    expect((await captureProbes(dir)).icons).toEqual(iconProbe);
    expect((await captureHints(dir)).buttonRadii).toEqual({ full: 1 });
  });
  it("a month rendered before the probes has none, and a probe of an unknown shape version is not measured", async () => {
    await writeMonth({ attempts: [{ timestamp: "1", result: "ok", facts: { motionProbe: { ...motionProbe("future"), version: 2 } } }] });
    expect(await captureProbes(dir)).toEqual({});
    await writeMonth({ attempts: { not: "a list" } });
    expect(await captureProbes(dir)).toEqual({});
    expect(await captureHints(dir)).toEqual({ cta: undefined, ctaCandidates: undefined, buttonRadii: undefined, viewportHeight: undefined });
  });
});

describe("assembleBrand hands the snapshot to the signature builders and attaches only what they build", () => {
  const meta = { picked: { timestamp: "1" }, attempts: [{ timestamp: "1", result: "ok", facts: { motionProbe: motionProbe("picked"), iconProbe } }] };

  it("passes css with its index URLs, the html, the probes and the logo markup", async () => {
    await writeMonth(meta);
    const snap = await readSnapshotInputs(dir, "2020-01");
    expect(snap.probes.motion?.tracks[0].tag).toBe("picked");
    expect(snap.index.map((e) => e.file)).toEqual(["0.css", "1.css"]);
    assembleBrand({ dembrandt: DEM, snapshot: snap, logo: { file: "2020-01.logo.svg", format: "svg", tier: "markup", source: "example.test/logo.svg" } });
    const m = vi.mocked(motionSignature).mock.calls[0][0];
    expect(m.css).toEqual([
      { url: "https://web.archive.org/web/2020cs_/https://example.test/site.css", file: "0.css", text: ".b{transition:opacity 150ms ease-out}" },
      { url: "https://web.archive.org/_static/css/banner.css", file: "1.css", text: ".wb{color:red}" },
    ]);
    expect(m.html).toContain("<header>");
    expect(m.probe).toBe(snap.probes.motion);
    expect(m.raw).toBe(DEM);
    expect(m.logoSource).toBe(DEM.logo!.markup);
    const i = vi.mocked(iconSignature).mock.calls[0][0];
    expect(i.probe).toBe(snap.probes.icons);
    expect(i.css).toEqual(m.css);
    expect(i.logo).toEqual({ format: "svg", source: "example.test/logo.svg", markup: DEM.logo!.markup });
  });

  it("undefined from a builder leaves no key at all, so no stored record changes", async () => {
    await writeMonth(meta);
    const brand = assembleBrand({ dembrandt: DEM, snapshot: await readSnapshotInputs(dir, "2020-01") });
    expect(Object.keys(brand)).not.toContain("motion");
    expect(Object.keys(brand)).not.toContain("icons");
  });

  it("a built signature is attached as is, and nothing else in the record moves", async () => {
    await writeMonth(meta);
    const snap = await readSnapshotInputs(dir, "2020-01");
    const without = assembleBrand({ dembrandt: DEM, snapshot: snap });
    const motion = { version: 1, caveats: ["synthetic"] } as unknown as MotionSignature;
    const icons = { version: 1, families: [] } as unknown as IconSignature;
    vi.mocked(motionSignature).mockReturnValue(motion);
    vi.mocked(iconSignature).mockReturnValue(icons);
    const withSigs = assembleBrand({ dembrandt: DEM, snapshot: snap });
    expect(withSigs.motion).toBe(motion);
    expect(withSigs.icons).toBe(icons);
    const { motion: _m, icons: _i, ...rest } = withSigs;
    expect(rest).toEqual(without);
  });

  it("a hand-built snapshot without index or probes still assembles", () => {
    assembleBrand({ dembrandt: DEM, snapshot: { html: "", css: [".x{}"], hints: {} } });
    expect(vi.mocked(motionSignature).mock.calls[0][0]).toMatchObject({ css: [{ text: ".x{}" }], html: "", probe: undefined });
  });
});
