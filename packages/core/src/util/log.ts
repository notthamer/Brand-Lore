const start = Date.now();
const stamp = () => `[${((Date.now() - start) / 1000).toFixed(1).padStart(6)}s]`;

let infoStream: NodeJS.WriteStream = process.stdout;

/** Send progress lines to stderr so stdout can carry machine-readable output (brandlore plan --json). */
export function logToStderr(): void {
  infoStream = process.stderr;
}

export const log = {
  info: (msg: string) => infoStream.write(`${stamp()} ${msg}\n`),
  warn: (msg: string) => console.warn(`${stamp()} ! ${msg}`),
  error: (msg: string) => console.error(`${stamp()} x ${msg}`),
};
