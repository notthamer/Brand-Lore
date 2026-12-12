/**
 * Draft chapter titles from the copy series (pre-registered): campaign months, which detection found as transients
 * with a campaign reason, are skipped; the modal headline is taken only when it holds at least half of the era's
 * snapshots; otherwise the era's opening headline; otherwise its title tag without the brand's own segments. When
 * the series' h1 is not a headline (detection's headline check), headline rules are off. Nothing here is checked
 * against the raw archived HTML yet, so every draft says checked: false.
 */
import { collapseDoubled } from "./copy.js";
import type { CopyRowT, EraRecordT } from "./schema.js";

/** Share of an era's snapshots the modal headline must hold. */
export const MODAL_MIN_SHARE = 0.5;

export interface ChapterEra { start: string; snapshots: string[] }

export function titleDrafts(eras: ChapterEra[], copy: ReadonlyMap<string, CopyRowT>, opts: { campaign: ReadonlySet<string>; headlinesAvailable: boolean }): EraRecordT["titleDraft"][] {
  const out: EraRecordT["titleDraft"][] = [];
  let prevKey: string | null = null;
  for (const era of eras) {
    const snaps = [...era.snapshots].sort().filter((m) => !opts.campaign.has(m) && copy.has(m));
    let draft: { text: string; month: string; rule: "opening" | "modal" | "title_tag"; key: string } | null = null;
    if (opts.headlinesAvailable && snaps.length) {
      const counts = new Map<string, { n: number; first: string }>();
      for (const m of snaps) {
        const k = copy.get(m)!.headlineKey;
        if (!k) continue;
        const c = counts.get(k);
        if (c) c.n++; else counts.set(k, { n: 1, first: m });
      }
      const modal = [...counts.entries()].sort((a, b) => b[1].n - a[1].n || a[1].first.localeCompare(b[1].first))[0];
      if (modal && modal[1].n >= snaps.length * MODAL_MIN_SHARE) draft = { text: copy.get(modal[1].first)!.headline, month: modal[1].first, rule: "modal", key: `h:${modal[0]}` };
      else {
        const opening = snaps.find((m) => copy.get(m)!.headlineKey);
        if (opening) draft = { text: copy.get(opening)!.headline, month: opening, rule: "opening", key: `h:${copy.get(opening)!.headlineKey}` };
      }
    }
    if (!draft) {
      const titled = snaps.find((m) => copy.get(m)!.titleKey);
      if (titled) draft = { text: copy.get(titled)!.title, month: titled, rule: "title_tag", key: `t:${copy.get(titled)!.titleKey}` };
    }
    out.push(draft
      ? { text: collapseDoubled(draft.text), month: draft.month, rule: draft.rule, continued: prevKey === draft.key, checked: false }
      : { text: null, month: null, rule: "none", continued: false, checked: false });
    prevKey = draft?.key ?? null;
  }
  return out;
}
