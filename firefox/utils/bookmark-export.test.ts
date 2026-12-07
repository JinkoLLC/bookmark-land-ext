import { describe, expect, it } from "vitest";
import type { Collection, Id } from "@convex/dataModel";
import {
  buildBrowserExport,
  buildLibraryExport,
  escapeCsvCell,
  exportFileName,
  fetchLibraryExportDocument,
  serializeExport,
  type LibraryBookmarkInput,
} from "./bookmark-export";
import type { NativeNode } from "./import-tree";

const FIXED_DATE = new Date("2026-06-15T12:00:00.000Z");

describe("buildBrowserExport", () => {
  it("preserves folders, bookmarks, and bookmarklets as data", () => {
    const roots: NativeNode[] = [
      {
        id: "1",
        title: "Bookmarks bar",
        children: [
          { id: "10", title: "Loose", url: "https://example.com" },
          {
            id: "11",
            title: "Dev",
            children: [
              { id: "12", title: "Run script", url: "javascript:alert(1)" },
            ],
          },
        ],
      },
    ];

    const doc = buildBrowserExport(roots, FIXED_DATE);
    expect(doc.version).toBe(1);
    expect(doc.source).toBe("browser");
    expect(doc.exportedAt).toBe("2026-06-15T12:00:00.000Z");
    expect(doc.collections.map((c) => c.path)).toEqual(["Bookmarks bar", "Bookmarks bar / Dev"]);
    expect(doc.collections[1].parentId).toBe("1");
    expect(doc.bookmarks).toHaveLength(2);
    expect(doc.bookmarks[1].url).toBe("javascript:alert(1)");
    expect(doc.bookmarks[1].folderPath).toBe("Bookmarks bar / Dev");
  });
});

describe("buildLibraryExport", () => {
  it("strips shareToken, shareSlug, userId, and trashed collections", () => {
    const colA: Collection = {
      _id: "col_a" as Id<"collections">,
      _creationTime: 1000,
      userId: "user_secret",
      name: "Research",
      path: "research",
      depth: 0,
      order: 0,
      bookmarkCount: 1,
      isTrashed: false,
      notes: "Notes here",
      shareToken: "secret-token-123",
      shareSlug: "my-slug",
    };
    const colChild: Collection = {
      _id: "col_b" as Id<"collections">,
      _creationTime: 2000,
      userId: "user_secret",
      name: "Papers",
      path: "research/papers",
      depth: 1,
      order: 0,
      bookmarkCount: 1,
      isTrashed: false,
      parentId: colA._id,
    };
    const colTrashed: Collection = {
      _id: "col_t" as Id<"collections">,
      _creationTime: 3000,
      userId: "user_secret",
      name: "Old",
      path: "old",
      depth: 0,
      order: 1,
      bookmarkCount: 0,
      isTrashed: true,
    };
    const bookmarks: LibraryBookmarkInput[] = [
      {
        _id: "bm_1",
        _creationTime: 4000,
        url: "https://example.org/paper",
        title: "Paper",
        domain: "example.org",
        type: "article",
        tags: ["ml"],
        isFavorite: true,
        description: "Summary",
        collectionId: colChild._id,
        savedAt: 4000,
      },
    ];

    const doc = buildLibraryExport([colA, colChild, colTrashed], bookmarks, FIXED_DATE);
    expect(doc.collections).toHaveLength(2);
    expect(doc.collections[1].path).toBe("Research / Papers");
    expect(doc.collections[0]).not.toHaveProperty("shareToken");
    expect(doc.collections[0]).not.toHaveProperty("shareSlug");
    expect(doc.collections[0]).not.toHaveProperty("userId");
    expect(doc.bookmarks[0]).not.toHaveProperty("userId");
    expect(doc.bookmarks[0].folderPath).toBe("Research / Papers");
  });
});

describe("serializeExport", () => {
  const sampleDoc = buildBrowserExport(
    [
      {
        id: "1",
        title: "Bar",
        children: [
          { id: "2", title: '=SUM(A1:A2) & "Quote" <tag>', url: "https://example.com/a(b)" },
          { id: "3", title: "Bookmarklet", url: "javascript:void(0)" },
        ],
      },
    ],
    FIXED_DATE,
  );

  it("serializes JSON with all bookmarks including bookmarklets", () => {
    const out = serializeExport(sampleDoc, "json");
    expect(out.omittedCount).toBe(0);
    const parsed = JSON.parse(out.content) as { bookmarks: { url: string }[] };
    expect(parsed.bookmarks).toHaveLength(2);
    expect(parsed.bookmarks[1].url).toBe("javascript:void(0)");
  });

  it("neutralizes spreadsheet formulas in CSV cells", () => {
    expect(escapeCsvCell("=1+1")).toBe("'=1+1");
    expect(escapeCsvCell("+cmd")).toBe("'+cmd");
    expect(escapeCsvCell("-1")).toBe("'-1");
    expect(escapeCsvCell("@SUM(1)")).toBe("'@SUM(1)");
    expect(escapeCsvCell("  =A1")).toBe("'  =A1");
    expect(escapeCsvCell("plain, text")).toBe('"plain, text"');

    const out = serializeExport(sampleDoc, "csv");
    expect(out.content).toContain(`"'=SUM(A1:A2) & ""Quote"" <tag>"`);
  });

  it("escapes HTML, preserves nested and empty folders, and omits non-http(s) URLs in Netscape HTML export", () => {
    const nestedDoc = buildBrowserExport(
      [
        {
          id: "1",
          title: "Bar",
          children: [
            {
              id: "10",
              title: "Research",
              children: [
                {
                  id: "11",
                  title: "Papers",
                  children: [
                    { id: "2", title: '=SUM(A1:A2) & "Quote" <tag>', url: "https://example.com/a(b)" },
                    { id: "3", title: "Bookmarklet", url: "javascript:void(0)" },
                  ],
                },
                { id: "12", title: "Empty", children: [] },
              ],
            },
          ],
        },
      ],
      FIXED_DATE,
    );
    const out = serializeExport(nestedDoc, "html");
    expect(out.omittedCount).toBe(1);
    expect(out.content).toContain("<!DOCTYPE NETSCAPE-Bookmark-file-1>");
    expect(out.content).toContain("<DT><H3>Research</H3>");
    expect(out.content).toContain("<DT><H3>Papers</H3>");
    expect(out.content).toContain("<DT><H3>Empty</H3>");
    expect(out.content).not.toContain("Research / Papers");
    expect(out.content).toContain("&amp; &quot;Quote&quot; &lt;tag&gt;");
    expect(out.content).not.toContain("javascript:");
  });

  it("escapes raw HTML in titles, folders, and tags and omits non-http(s) URLs in Markdown export", () => {
    const out = serializeExport(sampleDoc, "markdown");
    expect(out.omittedCount).toBe(1);
    expect(out.content).toContain("\\<tag\\>");
    expect(out.content).toContain("(<https://example.com/a(b)>)");
    expect(out.content).not.toContain("javascript:");
  });

  it("ignores Firefox bookmark separators in browser exports", () => {
    const doc = buildBrowserExport(
      [
        {
          id: "menu________",
          title: "Bookmarks Menu",
          children: [
            { id: "sep1", title: "", type: "separator" },
            { id: "b1", title: "Example", url: "https://example.com" },
            {
              id: "f1",
              title: "Work",
              children: [{ id: "sep2", title: "", type: "separator" }],
            },
          ],
        },
      ],
      FIXED_DATE,
    );
    expect(doc.collections.map((c) => c.name)).toEqual(["Bookmarks Menu", "Work"]);
    expect(doc.bookmarks).toHaveLength(1);
  });
});

describe("exportFileName", () => {
  it("formats predictable dated filenames", () => {
    expect(exportFileName("library", "json", new Date(2026, 5, 5))).toBe(
      "bookmark-land-library-2026-06-05.json",
    );
    expect(exportFileName("browser", "markdown", new Date(2026, 5, 5))).toBe(
      "browser-bookmarks-2026-06-05.md",
    );
  });
});

describe("fetchLibraryExportDocument", () => {
  it("aborts and returns null when auth is revoked while the final page is in flight", async () => {
    let signedIn = true;
    let markSecondPageRequested!: () => void;
    const secondPageRequested = new Promise<void>((resolve) => {
      markSecondPageRequested = resolve;
    });
    let resolveSecondPage!: (value: {
      page: LibraryBookmarkInput[];
      isDone: boolean;
      continueCursor: string;
    }) => void;
    const secondPage = new Promise<{
      page: LibraryBookmarkInput[];
      isDone: boolean;
      continueCursor: string;
    }>((resolve) => {
      resolveSecondPage = resolve;
    });

    const promise = fetchLibraryExportDocument({
      fetchCollections: async () => [],
      fetchPage: (cursor) => {
        if (cursor === null) {
          return Promise.resolve({
            page: [
              {
                _id: "b1",
                _creationTime: 1,
                url: "https://example.com/1",
                title: "One",
                domain: "example.com",
                type: "link",
                tags: [],
                isFavorite: false,
              },
            ],
            isDone: false,
            continueCursor: "c1",
          });
        }
        markSecondPageRequested();
        return secondPage;
      },
      isCurrent: () => signedIn,
      exportedAt: FIXED_DATE,
    });

    // Wait until the final-page request has actually started, then revoke auth.
    await secondPageRequested;
    signedIn = false;
    resolveSecondPage({
      page: [
        {
          _id: "b2",
          _creationTime: 2,
          url: "https://example.com/2",
          title: "Two",
          domain: "example.com",
          type: "link",
          tags: [],
          isFavorite: false,
        },
      ],
      isDone: true,
      continueCursor: "",
    });

    await expect(promise).resolves.toBeNull();
  });
});
