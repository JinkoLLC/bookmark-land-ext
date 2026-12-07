import { normalizeUrl } from "../shared/url";
import { isSaveableUrl, prepareSaveArgs } from "./quick-save";

export interface OpenTabCandidate {
  url?: string;
  title?: string;
}

export interface PreparedOpenTabs {
  bookmarks: { url: string; title?: string }[];
  saveableCount: number;
  duplicateTabCount: number;
  unsupportedCount: number;
}

/**
 * Filters tabs from the current window down to unique, saveable web pages,
 * matching Quick save's URL and title rules.
 */
export function prepareOpenTabs(tabs: readonly OpenTabCandidate[]): PreparedOpenTabs {
  const bookmarks: { url: string; title?: string }[] = [];
  const seen = new Set<string>();
  let duplicateTabCount = 0;
  let unsupportedCount = 0;

  for (const tab of tabs) {
    if (!isSaveableUrl(tab.url)) {
      unsupportedCount += 1;
      continue;
    }
    const normalized = normalizeUrl(tab.url);
    if (seen.has(normalized)) {
      duplicateTabCount += 1;
      continue;
    }
    seen.add(normalized);
    bookmarks.push(prepareSaveArgs({ url: tab.url, title: tab.title }));
  }

  return {
    bookmarks,
    saveableCount: bookmarks.length,
    duplicateTabCount,
    unsupportedCount,
  };
}

/** Default Collection name for Save all open tabs, matching Browser import's naming style. */
export function openTabsCollectionName(now: Date): string {
  const when = new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(now);
  return `Open tabs ${when}`;
}
