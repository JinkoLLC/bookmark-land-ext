import trackingParams from "../shared/tracking-params.json";

const TRACKING_PARAM_SET = new Set(trackingParams.map((param) => param.toLowerCase()));

export interface CleanUrlResult {
  cleanUrl: string;
  removedParams: string[];
}

function decodeParamName(rawKey: string): string {
  try {
    return decodeURIComponent(rawKey.replace(/\+/g, " ")).toLowerCase();
  } catch {
    return rawKey.toLowerCase();
  }
}

/**
 * Strips known tracking parameters from an http(s) URL while preserving the
 * exact raw spelling and order of every retained query parameter (so signed
 * URLs or percent-encoded values are never rewritten by URLSearchParams).
 */
export function stripTrackingParams(rawUrl: string): CleanUrlResult {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { cleanUrl: rawUrl, removedParams: [] };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { cleanUrl: rawUrl, removedParams: [] };
  }
  const hashStart = rawUrl.indexOf("#");
  const queryStart = rawUrl.indexOf("?");
  if (queryStart < 0 || (hashStart >= 0 && queryStart > hashStart)) {
    return { cleanUrl: rawUrl, removedParams: [] };
  }
  const rawQuery = hashStart >= 0 ? rawUrl.slice(queryStart + 1, hashStart) : rawUrl.slice(queryStart + 1);
  if (!rawQuery) {
    return { cleanUrl: rawUrl, removedParams: [] };
  }

  const kept: string[] = [];
  const removedParams: string[] = [];
  for (const segment of rawQuery.split("&")) {
    if (!segment) {
      kept.push(segment);
      continue;
    }
    const eqIndex = segment.indexOf("=");
    const rawKey = eqIndex >= 0 ? segment.slice(0, eqIndex) : segment;
    const decodedKey = decodeParamName(rawKey);
    if (TRACKING_PARAM_SET.has(decodedKey)) {
      removedParams.push(decodedKey);
    } else {
      kept.push(segment);
    }
  }

  if (removedParams.length === 0) {
    return { cleanUrl: rawUrl, removedParams: [] };
  }

  const beforeQuery = rawUrl.slice(0, queryStart);
  const hash = hashStart >= 0 ? rawUrl.slice(hashStart) : "";
  const nextQuery = kept.length > 0 ? `?${kept.join("&")}` : "";
  return {
    cleanUrl: `${beforeQuery}${nextQuery}${hash}`,
    removedParams,
  };
}

/**
 * Escapes untrusted text so it renders as literal Markdown (never raw HTML,
 * links, or formatting) across titles, headings, and tags.
 */
export function escapeMarkdownText(text: string): string {
  return text
    .replace(/[\r\n\t\x00-\x1f\x7f]+/g, " ")
    .trim()
    .replace(/([\\[\]<>`*_#&])/g, "\\$1");
}

/**
 * Formats a CommonMark link `[label](<destination>)`.
 * Escapes the label as literal Markdown text and uses an angle-bracket
 * destination so URLs containing parentheses or spaces stay valid CommonMark.
 */
export function formatMarkdownLink(title: string, url: string): string {
  const escapedLabel = escapeMarkdownText(title) || escapeMarkdownText(url);
  const escapedUrl = url
    .replace(/\\/g, "%5C")
    .replace(/</g, "%3C")
    .replace(/>/g, "%3E")
    .replace(/ /g, "%20")
    .replace(/\t/g, "%09")
    .replace(/\r/g, "%0D")
    .replace(/\n/g, "%0A")
    // CommonMark decodes character references in link destinations; escape `&`
    // only where it begins one so ordinary query strings stay untouched.
    .replace(/&(?=(?:#[0-9]+|#[xX][0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);)/g, "\\&");
  return `[${escapedLabel}](<${escapedUrl}>)`;
}
