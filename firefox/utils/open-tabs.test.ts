import { describe, expect, it } from "vitest";
import { openTabsCollectionName, prepareOpenTabs } from "./open-tabs";

describe("prepareOpenTabs", () => {
  it("keeps unique saveable web tabs and counts duplicates and unsupported tabs", () => {
    const result = prepareOpenTabs([
      { url: "https://example.com/a?utm_source=mail", title: "Page A" },
      { url: "http://www.example.com/a/", title: "Page A duplicate" },
      { url: "chrome://settings", title: "Settings" },
      { url: "https://docs.example.org/guide", title: "  Guide  " },
      { url: undefined, title: "Blank" },
    ]);

    expect(result.saveableCount).toBe(2);
    expect(result.duplicateTabCount).toBe(1);
    expect(result.unsupportedCount).toBe(2);
    expect(result.bookmarks).toEqual([
      { url: "https://example.com/a?utm_source=mail", title: "Page A" },
      { url: "https://docs.example.org/guide", title: "Guide" },
    ]);
  });

  it("truncates long tab titles to the server limit", () => {
    const longTitle = "x".repeat(150);
    const result = prepareOpenTabs([{ url: "https://example.com", title: longTitle }]);
    expect(result.bookmarks[0].title?.length).toBe(100);
  });
});

describe("openTabsCollectionName", () => {
  it("formats a human-readable default Collection name", () => {
    const name = openTabsCollectionName(new Date("2026-06-15T15:42:00Z"));
    expect(name.startsWith("Open tabs ")).toBe(true);
  });
});
