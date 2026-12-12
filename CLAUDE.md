# Brand Lore

Brand Lore is a time machine for brands: paste a URL, see every era the brand went through, why each changed, and what comes next. The full spec is `SPEC.md`. Read it before any task. Product direction and screens: `docs/product-direction.md`.
Insights (rebrand story, positioning, heirlooms, cadence) and designer views (contrast, type specimens, headline size, token export, components, imagery, full page, logos), with data checks and guards: `docs/insights-and-designer-views.md`.

## How we build

- One pipeline stage or less per task, in its own session. Plan first, then code.
- Pure logic gets unit tests. Every stage is verified by reading its real output for one brand before the next stage starts.
- Each stage reads the previous stage's cached output and writes its own; reruns skip finished work.
- Log every non-obvious choice as one line in `DECISIONS.md`.
- Commit after every task.

## Layout

- `packages/core` is the open-source CLI and pipeline (`brandlore`). It never renders UI.

## Commands

The full `npx brandlore` command reference is the `brandlore-cli` skill (`.claude/skills/brandlore-cli/SKILL.md`).

Paid: `extract --provider taste` (2 credits a month, explicit months only), `timeline` ($1.00 and 10 searches a brand by default), `extract --renormalise --restyle` (about $0.015 a month), `founded` (1-2 cents a site, cached), `lore` (about 1-4 cents a brand, cached). Check the cost before running them.

Keys live in `.env` (gitignored): `TASTE_API_KEY`, `ANTHROPIC_API_KEY` (also used by the identity step in `plan`), optional `TASTE_CREDIT_USD`. `--no-identity` skips the model call; `--from` always wins. Dembrandt needs `npx dembrandt install-browser` once.

Rules were audited for overfitting on 2026-10-31: `docs/overfit-audit.md` lists what was found and fixed and the held-out protocol every new rule must follow (motivation from at least two held-out brands, brand-neutral property tests).

Exit codes: 0 done, 1 failed, 2 not archived, 3 partial (retryable months, failed or degraded extractions, a partial eras file). `BRANDLORE_DEBUG=1` prints stacks. Extract reads its months from the snapshots on disk; it needs no archive access.

Default window: brand start (identity) to now, capped at 15 years; 10 years back without identity. Long runs: the CLI paces the archive (1 request/s, one render in flight), keeps the Mac awake and holds `data/.lock`; see `docs/archive-pacing.md`. A stopped run resumes with the same command.

## Stage status

- [x] Stage 1 Ingest: `packages/core/src/ingest`
- [x] Stage 2 Extract: `packages/core/src/extract`, providers in `packages/core/src/providers`
- [x] Stage 3 Detect eras: `packages/core/src/detect` (16/19 labelled rebrands, 0.25 false per brand on four development brands; held-out brands not yet labelled)
- [x] Enhancement pass, overfitting audit and code review (2026-10-31): see `docs/overfit-audit.md` and DECISIONS; style eval top-1 58%, top-2 63% (targets not met, frozen until held-out labels)
- [x] Motion and icon signatures (2026-10-31), zero detection weight: blind-adjudicated on ten development months, ours 81% of contested cells, 65% without keyframes; human spot-check pending
- [ ] Stage 4 Explain: tasks A0, A (`packages/core/src/history`) and B1 (`packages/core/src/events`) done; company timeline tasks 1–4 done (`packages/core/src/timeline`, `docs/company-timeline-plan.md`); B2, B3, C1, C2 to build per `docs/stage-4-draft.md`
- [ ] Stage 5 Predict (paused 2026-11-04; owner's answers in DECISIONS)
