import { useEffect, useState } from "react";
import catalog from "#release-catalog";

/**
 * Whether installers are published. Until they are, nothing names the visitor's system: "Download
 * for Windows" would promise a file the download page cannot give yet.
 */
export const PUBLISHED = catalog.release !== null;

export type Platform = "Windows" | "macOS" | "Linux";

/**
 * The visitor's desktop system, once the page runs, so a Download can name it. Null on the server,
 * before the page runs, and on phones and tablets, which Ghost does not run on.
 */
export function usePlatform(): Platform | null {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useEffect(() => {
    const agent = navigator.userAgent;
    if (/Android|iPhone|iPad|iPod/.test(agent)) return;
    if (/Windows/.test(agent)) setPlatform("Windows");
    else if (/Macintosh|Mac OS X/.test(agent)) setPlatform("macOS");
    else if (/Linux|X11/.test(agent)) setPlatform("Linux");
  }, []);
  return PUBLISHED ? platform : null;
}
