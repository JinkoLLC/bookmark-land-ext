import type { Collection } from "@convex/dataModel";
import { extractDomain } from "../shared/url";
import { escapeMarkdownText, formatMarkdownLink } from "./clean-url";
import { isBookmarkSeparator, type NativeNode } from "./import-tree";

export type ExportSource = "library" | "browser";
export type ExportFormat = "json" | "html" | "csv" | "markdown";

/** Explicit allowlisted collection/folder shape (never includes share tokens or account IDs). */
export interface ExportCollection {
  id: string;
  name: string;
  parentId?: string;
  path: string;
  icon?: string;
  color?: string;
  notes?: string;
  createdAt?: number;
}

/** Explicit allowlisted bookmark shape (never includes account IDs). */
export interface ExportBookmark {
  url: string;
  title: string;
  site: string;
  folderPath?: string;
  collectionId?: string;
  tags?: string[];
  isFavorite?: boolean;
  description?: string;
  type?: string;
  linkStatus?: string;
  savedAt?: number;
  createdAt?: number;
}

export interface ExportDocument {
  version: 1;
  exportedAt: string;
  source: ExportSource;
  collections: ExportCollection[];
  bookmarks: ExportBookmark[];
}

export interface SerializedExport {
  content: string;
  mimeType: string;
  /** Bookmarks omitted because the target format only supports http(s) URLs. */
  omittedCount: number;
}

/** Minimal bookmark shape returned by api.bookmarks.list. */
export interface LibraryBookmarkInput {
  _id: string;
  _creationTime: number;
  url: string;
  title: string;
  domain: string;
  type: string;
  tags: string[];
  isFavorite: boolean;
  savedAt?: number;
  description?: string;
  collectionId?: string;
  linkStatus?: string;
}

/**
 * Builds an export document from Chrome's native bookmark tree (read-only).
 * Preserves all native bookmarks (including bookmarklets as data in JSON)
 * along with their folder hierarchy.
 */
export function buildBrowserExport(roots: NativeNode[], exportedAt = new Date()): ExportDocument {
  const collections: ExportCollection[] = [];
  const bookmarks: ExportBookmark[] = [];

  const walk = (node: NativeNode, parentId: string | undefined, parentPath: string[]) => {
    const name = node.title.trim() || "Untitled";
    const pathParts = [...parentPath, name];
    const path = pathParts.join(" / ");
    collections.push({
      id: node.id,
      name,
      ...(parentId ? { parentId } : {}),
      path,
    });

    for (const child of node.children ?? []) {
      if (isBookmarkSeparator(child)) continue;
      if (child.url !== undefined) {
        if (!child.url.trim()) continue;
        bookmarks.push({
          url: child.url,
          title: child.title.trim() || child.url,
          site: extractDomain(child.url),
          folderPath: path,
          collectionId: node.id,
        });
      } else {
        walk(child, node.id, pathParts);
      }
    }
  };

  for (const root of roots) {
    const children = root.children ?? [];
    if (children.length === 0) continue;
    const rootName = root.title.trim() || "Bookmarks";
    collections.push({
      id: root.id,
      name: rootName,
      path: rootName,
    });

    for (const child of children) {
      if (isBookmarkSeparator(child)) continue;
      if (child.url !== undefined) {
        if (!child.url.trim()) continue;
        bookmarks.push({
          url: child.url,
          title: child.title.trim() || child.url,
          site: extractDomain(child.url),
          folderPath: rootName,
          collectionId: root.id,
        });
      } else {
        walk(child, root.id, [rootName]);
      }
    }
  }

  return {
    version: 1,
    exportedAt: exportedAt.toISOString(),
    source: "browser",
    collections,
    bookmarks,
  };
}

/**
 * Builds an export document from bookmark.land collections and bookmarks.
 * Strips internal account IDs, share tokens, and trashed collections.
 */
export function buildLibraryExport(
  rawCollections: readonly Collection[],
  rawBookmarks: readonly LibraryBookmarkInput[],
  exportedAt = new Date(),
): ExportDocument {
  const activeCollections = rawCollections.filter((c) => !c.isTrashed);
  const byId = new Map(activeCollections.map((c) => [c._id as string, c]));

  const pathFor = (id: string): string => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let current = byId.get(id);
    while (current && !seen.has(current._id)) {
      seen.add(current._id);
      parts.unshift(current.name);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return parts.join(" / ");
  };

  const collections: ExportCollection[] = activeCollections.map((c) => ({
    id: c._id,
    name: c.name,
    ...(c.parentId && byId.has(c.parentId) ? { parentId: c.parentId } : {}),
    path: pathFor(c._id),
    ...(c.icon ? { icon: c.icon } : {}),
    ...(c.color ? { color: c.color } : {}),
    ...(c.notes ? { notes: c.notes } : {}),
    createdAt: c._creationTime,
  }));

  const pathById = new Map(collections.map((c) => [c.id, c.path]));

  const bookmarks: ExportBookmark[] = rawBookmarks.map((b) => {
    const folderPath = b.collectionId ? pathById.get(b.collectionId) : undefined;
    return {
      url: b.url,
      title: b.title || b.url,
      site: b.domain || extractDomain(b.url),
      ...(folderPath ? { folderPath } : {}),
      ...(b.collectionId && folderPath ? { collectionId: b.collectionId } : {}),
      ...(b.tags.length > 0 ? { tags: [...b.tags] } : {}),
      ...(b.isFavorite ? { isFavorite: true } : {}),
      ...(b.description ? { description: b.description } : {}),
      type: b.type,
      ...(b.linkStatus ? { linkStatus: b.linkStatus } : {}),
      ...(b.savedAt !== undefined ? { savedAt: b.savedAt } : {}),
      createdAt: b._creationTime,
    };
  });

  return {
    version: 1,
    exportedAt: exportedAt.toISOString(),
    source: "library",
    collections,
    bookmarks,
  };
}

function isHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Neutralizes spreadsheet formula injection (OWASP CSV Injection) and applies
 * RFC 4180 quoting.
 */
export function escapeCsvCell(value: string): string {
  const formulaPrefix = /^[\t\r ]*[=+\-@]|^[\t\r]/;
  const safe = formulaPrefix.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function groupByFolder(bookmarks: readonly ExportBookmark[]): Map<string, ExportBookmark[]> {
  const groups = new Map<string, ExportBookmark[]>();
  for (const bookmark of bookmarks) {
    const key = bookmark.folderPath || "Unsorted";
    const list = groups.get(key);
    if (list) list.push(bookmark);
    else groups.set(key, [bookmark]);
  }
  return groups;
}

function serializeHtml(doc: ExportDocument): { content: string; omittedCount: number } {
  let omittedCount = 0;
  const safeBookmarks = doc.bookmarks.filter((b) => {
    if (isHttpUrl(b.url)) return true;
    omittedCount += 1;
    return false;
  });

  const collectionById = new Map(doc.collections.map((c) => [c.id, c]));
  const childrenByParent = new Map<string | undefined, ExportCollection[]>();
  for (const col of doc.collections) {
    const parentKey = col.parentId && collectionById.has(col.parentId) ? col.parentId : undefined;
    const list = childrenByParent.get(parentKey);
    if (list) list.push(col);
    else childrenByParent.set(parentKey, [col]);
  }

  const bookmarksByCollection = new Map<string, ExportBookmark[]>();
  const unsorted: ExportBookmark[] = [];
  for (const b of safeBookmarks) {
    if (b.collectionId && collectionById.has(b.collectionId)) {
      const list = bookmarksByCollection.get(b.collectionId);
      if (list) list.push(b);
      else bookmarksByCollection.set(b.collectionId, [b]);
    } else {
      unsorted.push(b);
    }
  }

  const heading = doc.source === "library" ? "bookmark.land Bookmarks" : "Browser Bookmarks";
  const lines: string[] = [
    "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
    "<!-- This is an automatically generated file.",
    "     It will be read and overwritten.",
    "     DO NOT EDIT! -->",
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    `<TITLE>${escapeHtml(heading)}</TITLE>`,
    `<H1>${escapeHtml(heading)}</H1>`,
    "<DL><p>",
  ];

  const emitBookmark = (item: ExportBookmark, indent: string) => {
    const addDate = item.savedAt ?? item.createdAt;
    const dateAttr = addDate !== undefined ? ` ADD_DATE="${Math.floor(addDate / 1000)}"` : "";
    const tagsAttr =
      item.tags && item.tags.length > 0 ? ` TAGS="${escapeHtml(item.tags.join(","))}"` : "";
    lines.push(
      `${indent}<DT><A HREF="${escapeHtml(item.url)}"${dateAttr}${tagsAttr}>${escapeHtml(item.title)}</A>`,
    );
    if (item.description) {
      lines.push(`${indent}<DD>${escapeHtml(item.description)}`);
    }
  };

  const visited = new Set<string>();
  const emitFolder = (col: ExportCollection, depth: number) => {
    if (visited.has(col.id)) return;
    visited.add(col.id);
    const indent = "    ".repeat(depth);
    const childIndent = "    ".repeat(depth + 1);
    lines.push(`${indent}<DT><H3>${escapeHtml(col.name)}</H3>`);
    lines.push(`${indent}<DL><p>`);
    for (const item of bookmarksByCollection.get(col.id) ?? []) {
      emitBookmark(item, childIndent);
    }
    for (const child of childrenByParent.get(col.id) ?? []) {
      emitFolder(child, depth + 1);
    }
    lines.push(`${indent}</DL><p>`);
  };

  for (const root of childrenByParent.get(undefined) ?? []) {
    emitFolder(root, 1);
  }
  if (unsorted.length > 0) {
    lines.push("    <DT><H3>Unsorted</H3>");
    lines.push("    <DL><p>");
    for (const item of unsorted) {
      emitBookmark(item, "        ");
    }
    lines.push("    </DL><p>");
  }

  lines.push("</DL><p>");
  return { content: `${lines.join("\n")}\n`, omittedCount };
}

function serializeCsv(doc: ExportDocument): string {
  const header = ["title", "url", "site", "folder", "tags", "favorite", "saved_at", "description"];
  const rows = [header.join(",")];
  for (const b of doc.bookmarks) {
    const savedAtIso =
      b.savedAt !== undefined
        ? new Date(b.savedAt).toISOString()
        : b.createdAt !== undefined
          ? new Date(b.createdAt).toISOString()
          : "";
    const cells = [
      b.title,
      b.url,
      b.site,
      b.folderPath ?? "",
      b.tags?.join("; ") ?? "",
      b.isFavorite ? "true" : "false",
      savedAtIso,
      b.description ?? "",
    ];
    rows.push(cells.map(escapeCsvCell).join(","));
  }
  return `${rows.join("\r\n")}\r\n`;
}

function serializeMarkdown(doc: ExportDocument): { content: string; omittedCount: number } {
  let omittedCount = 0;
  const safeBookmarks = doc.bookmarks.filter((b) => {
    if (isHttpUrl(b.url)) return true;
    omittedCount += 1;
    return false;
  });

  const groups = groupByFolder(safeBookmarks);
  const heading = doc.source === "library" ? "bookmark.land library" : "Browser bookmarks";
  const lines: string[] = [`# ${heading}`, "", `Exported ${doc.exportedAt}`, ""];

  for (const [folder, items] of groups) {
    lines.push(`## ${escapeMarkdownText(folder)}`, "");
    for (const item of items) {
      const tags =
        item.tags && item.tags.length > 0
          ? ` — ${item.tags.map((t) => `#${escapeMarkdownText(t)}`).join(" ")}`
          : "";
      lines.push(`- ${formatMarkdownLink(item.title, item.url)}${tags}`);
    }
    lines.push("");
  }

  return { content: lines.join("\n"), omittedCount };
}

export function serializeExport(doc: ExportDocument, format: ExportFormat): SerializedExport {
  switch (format) {
    case "json":
      return {
        content: `${JSON.stringify(doc, null, 2)}\n`,
        mimeType: "application/json;charset=utf-8",
        omittedCount: 0,
      };
    case "html": {
      const { content, omittedCount } = serializeHtml(doc);
      return {
        content,
        mimeType: "text/html;charset=utf-8",
        omittedCount,
      };
    }
    case "csv":
      return {
        content: serializeCsv(doc),
        mimeType: "text/csv;charset=utf-8",
        omittedCount: 0,
      };
    case "markdown": {
      const { content, omittedCount } = serializeMarkdown(doc);
      return {
        content,
        mimeType: "text/markdown;charset=utf-8",
        omittedCount,
      };
    }
  }
}

export function exportFileName(source: ExportSource, format: ExportFormat, now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const prefix = source === "library" ? "bookmark-land-library" : "browser-bookmarks";
  const ext = format === "markdown" ? "md" : format;
  return `${prefix}-${year}-${month}-${day}.${ext}`;
}

export interface PaginatedBookmarkPage {
  page: LibraryBookmarkInput[];
  isDone: boolean;
  continueCursor: string;
}

/**
 * Loads collections and all bookmark pages for a library export, checking
 * `isCurrent()` before and after every await so sign-out, account switch, or
 * cancellation stops the run before returning any data.
 */
export async function fetchLibraryExportDocument({
  fetchCollections,
  fetchPage,
  isCurrent,
  onProgress,
  exportedAt,
}: {
  fetchCollections: () => Promise<readonly Collection[]>;
  fetchPage: (cursor: string | null) => Promise<PaginatedBookmarkPage>;
  isCurrent: () => boolean;
  onProgress?: (count: number) => void;
  exportedAt?: Date;
}): Promise<ExportDocument | null> {
  if (!isCurrent()) return null;
  const collections = await fetchCollections();
  if (!isCurrent()) return null;

  const bookmarks: LibraryBookmarkInput[] = [];
  let cursor: string | null = null;
  let done = false;

  while (!done) {
    if (!isCurrent()) return null;
    const page = await fetchPage(cursor);
    if (!isCurrent()) return null;
    bookmarks.push(...page.page);
    onProgress?.(bookmarks.length);
    done = page.isDone;
    cursor = page.continueCursor;
  }

  if (!isCurrent()) return null;
  return buildLibraryExport(collections, bookmarks, exportedAt);
}
