import { describe, expect, it } from "vitest";
import { analyzeBrowserBookmarks } from "./bookmark-audit";
import type { NativeNode } from "./import-tree";

describe("analyzeBrowserBookmarks", () => {
  it("does not count Chrome synthetic roots as folders or flag unused roots as empty", () => {
    const roots: NativeNode[] = [
      { id: "1", title: "Bookmarks bar", children: [] },
      { id: "2", title: "Other bookmarks", children: [] },
      { id: "3", title: "Mobile bookmarks", children: [] },
    ];
    const report = analyzeBrowserBookmarks(roots);
    expect(report.totalBookmarks).toBe(0);
    expect(report.totalFolders).toBe(0);
    expect(report.emptyFolders).toEqual([]);
    expect(report.maxDepth).toBe(0);
  });

  it("flags duplicates, empty folders, tracking URLs, unsaveable items, top sites, and deep folders (>5 levels)", () => {
    const roots: NativeNode[] = [
      {
        id: "1",
        title: "Bookmarks bar",
        children: [
          {
            id: "f1",
            title: "L1",
            children: [
              { id: "b1", title: "Example A", url: "https://www.example.com/page/?UTM_SOURCE=x" },
              {
                id: "f2",
                title: "L2",
                children: [
                  {
                    id: "f3",
                    title: "L3",
                    children: [
                      {
                        id: "f4",
                        title: "L4",
                        children: [
                          {
                            id: "f5",
                            title: "L5",
                            children: [
                              {
                                id: "f6",
                                title: "L6",
                                children: [
                                  { id: "b2", title: "Example B", url: "http://example.com/page" },
                                ],
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          { id: "empty", title: "Empty Folder", children: [] },
          { id: "js", title: "Bookmarklet", url: "javascript:void(0)" },
          { id: "long", title: "Too long", url: `https://example.org/${"a".repeat(2100)}` },
        ],
      },
    ];

    const report = analyzeBrowserBookmarks(roots);
    expect(report.totalBookmarks).toBe(4);
    expect(report.totalFolders).toBe(7); // L1..L6 + Empty Folder
    expect(report.maxDepth).toBe(6);

    // Default Browser import places folders under a new top-level Collection (baseDepth = 1),
    // so levels 1..4 fit and L5 (level 5) and L6 (level 6) flatten.
    expect(report.deepFolders.map((f) => f.name)).toEqual(["L6", "L5"]);
    expect(report.deepFolders[0].depth).toBe(6);
    expect(report.deepFolders[1].depth).toBe(5);

    // Duplicates by normalizeUrl
    expect(report.duplicateGroups).toHaveLength(1);
    expect(report.duplicateExtraCount).toBe(1);
    expect(report.duplicateGroups[0].site).toBe("example.com");

    // Empty folders
    expect(report.emptyFolders).toEqual([
      { name: "Empty Folder", path: "Bookmarks bar / Empty Folder" },
    ]);

    // Tracking URLs
    expect(report.trackingUrls).toHaveLength(1);
    expect(report.trackingUrls[0].removedParams).toEqual(["utm_source"]);

    // Unsaveable items
    expect(report.unsaveableItems).toHaveLength(2);
    expect(report.unsaveableItems.map((i) => i.reason)).toEqual(["scheme", "too-long"]);

    // Top sites uses extractDomain (includes overlong http(s) URLs, excludes non-web schemes)
    expect(report.topSites).toEqual([
      { site: "example.com", count: 2 },
      { site: "example.org", count: 1 },
    ]);
    expect(report.uniqueSiteCount).toBe(2);
  });

  it("ignores Firefox bookmark separators without counting them as empty folders", () => {
    const report = analyzeBrowserBookmarks([
      {
        id: "menu________",
        title: "Bookmarks Menu",
        children: [
          { id: "sep1", title: "", type: "separator" },
          {
            id: "f1",
            title: "Work",
            children: [
              { id: "sep2", title: "", type: "separator" },
              { id: "b1", title: "Example", url: "https://example.com" },
            ],
          },
        ],
      },
    ]);

    expect(report.totalBookmarks).toBe(1);
    expect(report.totalFolders).toBe(1);
    expect(report.emptyFolders).toEqual([]);
  });
});
