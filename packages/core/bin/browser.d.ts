export function browsers(): { core: string; build: string; ready: boolean }[];
export function ensureBrowser(say?: (text: string) => void): Promise<boolean>;
