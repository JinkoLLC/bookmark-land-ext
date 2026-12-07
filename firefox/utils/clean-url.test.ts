import { describe, expect, it } from "vitest";
import { formatMarkdownLink, stripTrackingParams } from "./clean-url";

describe("stripTrackingParams", () => {
  it("removes known tracking parameters while preserving raw spelling and order of retained params", () => {
    const raw =
      "https://example.com/path?a=hello%20world&utm_source=newsletter&sig=abc%2Bdef%3D&fbclid=123#section";
    const result = stripTrackingParams(raw);
    expect(result.cleanUrl).toBe("https://example.com/path?a=hello%20world&sig=abc%2Bdef%3D#section");
    expect(result.removedParams).toEqual(["utm_source", "fbclid"]);
  });

  it("drops the question mark when all query parameters are tracking params", () => {
    const result = stripTrackingParams("https://example.com/page?utm_medium=social&gclid=xyz#top");
    expect(result.cleanUrl).toBe("https://example.com/page#top");
    expect(result.removedParams).toEqual(["utm_medium", "gclid"]);
  });

  it("leaves URLs without tracking parameters completely untouched", () => {
    const raw = "https://www.example.com/items?sort=asc&q=a%20b";
    const result = stripTrackingParams(raw);
    expect(result.cleanUrl).toBe(raw);
    expect(result.removedParams).toEqual([]);
  });

  it("matches tracking parameter names case-insensitively", () => {
    const result = stripTrackingParams("https://example.com/?UTM_CAMPAIGN=spring&keep=1");
    expect(result.cleanUrl).toBe("https://example.com/?keep=1");
    expect(result.removedParams).toEqual(["utm_campaign"]);
  });

  it("does not strip query-like text inside a URL fragment", () => {
    const raw = "https://example.com/#/search?utm_source=docs&q=1";
    const result = stripTrackingParams(raw);
    expect(result.cleanUrl).toBe(raw);
    expect(result.removedParams).toEqual([]);
  });

  it("ignores non-http(s) and invalid URLs", () => {
    expect(stripTrackingParams("chrome://extensions/?utm_source=x")).toEqual({
      cleanUrl: "chrome://extensions/?utm_source=x",
      removedParams: [],
    });
    expect(stripTrackingParams("not a url")).toEqual({
      cleanUrl: "not a url",
      removedParams: [],
    });
  });
});

describe("formatMarkdownLink", () => {
  it("formats a CommonMark link with angle-bracket destination", () => {
    expect(formatMarkdownLink("Example", "https://example.com/a(b)")).toBe(
      "[Example](<https://example.com/a(b)>)",
    );
  });

  it("escapes brackets, backslashes, and raw HTML in the label and collapses newlines", () => {
    expect(formatMarkdownLink("Docs [v2] <script>alert(1)</script>\\new\nline", "https://example.com/docs")).toBe(
      "[Docs \\[v2\\] \\<script\\>alert(1)\\</script\\>\\\\new line](<https://example.com/docs>)",
    );
  });

  it("escapes angle brackets, spaces, and entity-like ampersands in the destination", () => {
    expect(formatMarkdownLink("Test", "https://example.com/<a b>?x=1&y=2&val=&amp;")).toBe(
      "[Test](<https://example.com/%3Ca%20b%3E?x=1&y=2&val=\\&amp;>)",
    );
  });

  it("falls back to the URL when the title is empty", () => {
    expect(formatMarkdownLink("   ", "https://example.com")).toBe(
      "[https://example.com](<https://example.com>)",
    );
  });
});
