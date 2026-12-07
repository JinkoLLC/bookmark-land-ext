import { extractDomain, normalizeUrl } from "../shared/url";
import { stripTrackingParams } from "./clean-url";
import { isBookmarkSeparator, type NativeNode } from "./import-tree";
import { isSaveableUrl } from "./quick-save";

const MAX_COLLECTION_DEPTH = 5; // collections may nest 5 levels: depths 0..4
const DEFAULT_IMPORT_BASE_DEPTH = 1; // default Browser import nests under a new top-level Collection
const TOP_SITES_LIMIT = 15;

export interface AuditBookmarkRef {
  title: string;
  url: string;
  folderPath: string;
}

export interface DuplicateGroup {
  normalizedUrl: string;
  site: string;
  items: AuditBookmarkRef[];
}

export interface EmptyFolderRef {
  name: string;
  path: string;
}

export interface DeepFolderRef {
  name: string;
  path: string;
  depth: number;
  bookmarkCount: number;
}

export interface TrackingUrlRef extends AuditBookmarkRef {
  removedParams: string[];
}

export interface UnsaveableItemRef extends AuditBookmarkRef {
  reason: "scheme" | "too-long";
}

export interface SiteCount {
  site: string;
  count: number;
}

export interface BookmarkAuditReport {
  totalBookmarks: number;
  totalFolders: number;
  uniqueSiteCount: number;
  maxDepth: number;
  duplicateGroups: DuplicateGroup[];
  duplicateExtraCount: number;
  emptyFolders: EmptyFolderRef[];
  deepFolders: DeepFolderRef[];
  trackingUrls: TrackingUrlRef[];
  unsaveableItems: UnsaveableItemRef[];
  topSites: SiteCount[];
}

/**
 * Read-only analysis of the browser's native bookmark tree.
 *
 * Depth rules match default Browser import (`import-tree.ts` with
 * `baseDepth = 1`, since the default destination is a new top-level
 * Collection): Chrome's synthetic roots are not counted as user folders or
 * flagged as empty, and user folders at level 5+ (`1 + depth >= 5`) will
 * flatten when imported into a new top-level Collection.
 */
export function analyzeBrowserBookmarks(roots: readonly NativeNode[]): BookmarkAuditReport {
  let totalBookmarks = 0;
  let totalFolders = 0;
  let maxDepth = 0;

  const byNormalized = new Map<string, AuditBookmarkRef[]>();
  const siteCounts = new Map<string, number>();
  const emptyFolders: EmptyFolderRef[] = [];
  const deepFolders: DeepFolderRef[] = [];
  const trackingUrls: TrackingUrlRef[] = [];
  const unsaveableItems: UnsaveableItemRef[] = [];

  const recordBookmark = (node: NativeNode, folderPath: string) => {
    const url = node.url ?? "";
    const title = node.title.trim() || url;
    const ref: AuditBookmarkRef = { title, url, folderPath };
    totalBookmarks += 1;

    if (!isSaveableUrl(url)) {
      const reason = /^https?:\/\//i.test(url) ? "too-long" : "scheme";
      unsaveableItems.push({ ...ref, reason });
      if (reason === "scheme") return;
    }

    const { cleanUrl, removedParams } = stripTrackingParams(url);
    if (removedParams.length > 0) {
      trackingUrls.push({ ...ref, removedParams });
    }

    const normalized = normalizeUrl(cleanUrl);
    const existing = byNormalized.get(normalized);
    if (existing) existing.push(ref);
    else byNormalized.set(normalized, [ref]);

    const site = extractDomain(url);
    siteCounts.set(site, (siteCounts.get(site) ?? 0) + 1);
  };

  /** Walks a user-created folder; returns total bookmarks in its subtree. */
  const walkFolder = (node: NativeNode, parentPath: string[], depth: number): number => {
    totalFolders += 1;
    const level = depth + 1;
    if (level > maxDepth) maxDepth = level;

    const name = node.title.trim() || "Untitled";
    const pathParts = [...parentPath, name];
    const path = pathParts.join(" / ");
    let directAndNestedBookmarks = 0;

    for (const child of node.children ?? []) {
      if (isBookmarkSeparator(child)) continue;
      if (child.url !== undefined) {
        recordBookmark(child, path);
        directAndNestedBookmarks += 1;
      } else {
        directAndNestedBookmarks += walkFolder(child, pathParts, depth + 1);
      }
    }

    if (directAndNestedBookmarks === 0) {
      emptyFolders.push({ name, path });
    }
    if (DEFAULT_IMPORT_BASE_DEPTH + depth >= MAX_COLLECTION_DEPTH) {
      deepFolders.push({
        name,
        path,
        depth: level,
        bookmarkCount: directAndNestedBookmarks,
      });
    }

    return directAndNestedBookmarks;
  };

  for (const root of roots) {
    const rootName = root.title.trim() || "Bookmarks";
    for (const child of root.children ?? []) {
      if (isBookmarkSeparator(child)) continue;
      if (child.url !== undefined) {
        recordBookmark(child, rootName);
      } else {
        walkFolder(child, [rootName], 0);
      }
    }
  }

  const duplicateGroups: DuplicateGroup[] = [];
  let duplicateExtraCount = 0;
  for (const [normalizedUrl, items] of byNormalized) {
    if (items.length > 1) {
      duplicateGroups.push({
        normalizedUrl,
        site: extractDomain(items[0].url),
        items,
      });
      duplicateExtraCount += items.length - 1;
    }
  }
  duplicateGroups.sort(
    (a, b) => b.items.length - a.items.length || a.site.localeCompare(b.site) || a.normalizedUrl.localeCompare(b.normalizedUrl),
  );

  const topSites: SiteCount[] = [...siteCounts.entries()]
    .map(([site, count]) => ({ site, count }))
    .sort((a, b) => b.count - a.count || a.site.localeCompare(b.site))
    .slice(0, TOP_SITES_LIMIT);

  return {
    totalBookmarks,
    totalFolders,
    uniqueSiteCount: siteCounts.size,
    maxDepth,
    duplicateGroups,
    duplicateExtraCount,
    emptyFolders,
    deepFolders,
    trackingUrls,
    unsaveableItems,
    topSites,
  };
}
