// CLI lines to run events, for the local runner (serve.mjs). The CLI prints human log lines, "[  12.3s] message", and
// no structured progress, so the runner reads the lines it already prints (packages/core/src/util/log.ts, ingest/run.ts,
// extract/run.ts, detect/run.ts). Anything not recognised comes back as a plain log line, so a new message never breaks a run.

const STAMP = /^\[\s*[\d.]+s\]\s?/;
const HEX = /#[0-9a-fA-F]{3,8}\b/;

/** One line of a stage's output to an event: {kind, ...}. `stage` is the stage key (ingest, extract, detect, ...). */
export function parseLine(stage, raw) {
  const line = String(raw).replace(/\r$/, "");
  const text = line.replace(STAMP, "").trimEnd();
  if (!text.trim()) return null;
  if (/^\s*[!x] /.test(text)) return { kind: "warn", text: text.replace(/^\s*[!x] /, "") };

  if (stage === "ingest") {
    let m = /^\s*(\d+)\/(\d+) (\d{4}-\d{2}) (ok|gap)\s*(.*?)\s*(\(cached\))?$/.exec(text);
    if (m) return { kind: "month", n: +m[1], total: +m[2], m: m[3], ok: m[4] === "ok", reason: m[4] === "gap" ? m[5] || "gap" : null, cached: !!m[6] };
    m = /^done: (\d+) ok, (\d+) gaps, (\d+) cached/.exec(text);
    if (m) return { kind: "done", ok: +m[1], gaps: +m[2], cached: +m[3] };
    m = /(\d+) cached, (\d+) to render/.exec(text);
    if (m) return { kind: "total", cached: +m[1], toRender: +m[2] };
  }
  if (stage === "extract") {
    let m = /^\S+: (\d+) rendered months on disk/.exec(text);
    if (m) return { kind: "total", total: +m[1] };
    m = /^(\d{4}-\d{2}) \S+ ok (\d+)s\s+primary (\S+) .*?\s{2}(.+?) \/ (.+?)\s{2}radius/.exec(text);
    if (m) { const usd = /\$([\d.]+)/.exec(text); return { kind: "look", m: m[1], sec: +m[2], primary: HEX.test(m[3]) ? m[3] : null, heading: m[4].trim(), body: m[5].trim(), usd: usd ? +usd[1] : 0 }; }
    m = /^(\d{4}-\d{2}) \S+ restyled/.exec(text);
    if (m) { const p = /primary (#[0-9a-fA-F]{3,8})/.exec(text), usd = /\$([\d.]+)/.exec(text); return { kind: "look", m: m[1], sec: 0, primary: p ? p[1] : null, heading: null, body: null, usd: usd ? +usd[1] : 0 }; }
    m = /^done: (\d+) ran, (?:(\d+) restyled, )?(\d+) reused, (\d+) cached.*?(\d+) failed/.exec(text);
    if (m) return { kind: "done", ran: +m[1], reused: +m[3], cached: +m[4], failed: +m[5] };
  }
  if (stage === "site") {
    let m = /^\s*(\d+)\/(\d+) (\S+) (\d{4}-\d{2}|era \d+) (ok|gap|none)\b\s*(.*?)\s*(\(cached\))?$/.exec(text);
    if (m) return { kind: "reading", n: +m[1], total: +m[2], page: m[3], m: /^\d{4}/.test(m[4]) ? m[4] : null, ok: m[5] === "ok", none: m[5] === "none", reason: m[5] === "gap" ? m[6] || "gap" : null, cached: !!m[7] };
    m = /= (\d+) reading\(s\) at most/.exec(text);
    if (m) return { kind: "total", total: +m[1] };
  }
  if (stage === "detect") {
    const m = /^wrote eras\.json: (\d+) eras.*\$([\d.]+) in (\d+) calls/.exec(text);
    if (m) return { kind: "eras", eras: +m[1], usd: +m[2], calls: +m[3] };
  }
  return { kind: "log", text: text.trim() };
}

/** Splits a stream into lines: feed chunks, get whole lines back; flush() returns the last partial line. */
export function lineSplitter() {
  let buf = "";
  return {
    push(chunk) { buf += chunk; const parts = buf.split("\n"); buf = parts.pop(); return parts; },
    flush() { const rest = buf; buf = ""; return rest ? [rest] : []; },
  };
}
