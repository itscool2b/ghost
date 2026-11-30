import type { WhatsNewData } from "../src/lib/whatsNew";

export const WORDED: number;

export function split(words: string): { head: string; rest: string };

export function whatsNewData(changelog: string, worded?: number): WhatsNewData;

export function whatsNewPlugin(): {
  name: string;
  enforce: "pre";
  transform(
    this: { addWatchFile(path: string): void },
    code: string,
    id: string,
  ): { code: string; map: null } | null;
};
