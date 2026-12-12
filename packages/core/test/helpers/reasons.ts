import type { BrokenReason } from "../../src/ingest/types.js";

/** Every BrokenReason, spelled out so the test fails when a reason is added without a gap line. */
const ALL: Record<BrokenReason, true> = {
  no_capture: true, archive_error: true, precheck: true, nav_error: true, redirect_loop: true, redirect_offsite: true, redirect_unarchived: true,
  redirect_drift: true, bot_wall: true, http_error: true, wayback_error_page: true, blank_page: true, error_page: true, missing_css: true, unstyled: true,
};
export const BROKEN_REASONS_FOR_TEST = Object.keys(ALL) as BrokenReason[];
