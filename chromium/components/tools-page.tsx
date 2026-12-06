import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@clerk/chrome-extension";
import { useConvex, useConvexAuth, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/api";
import { browser } from "wxt/browser";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  Loader2,
  RefreshCw,
  SearchCheck,
  ShieldCheck,
} from "lucide-react";
import { LibraryErrorBoundary } from "@/components/library-error-boundary";
import { StatusLine } from "@/components/status-line";
import { useStalled } from "@/hooks/use-stalled";
import { analyzeBrowserBookmarks, type BookmarkAuditReport } from "@/utils/bookmark-audit";
import {
  buildBrowserExport,
  exportFileName,
  fetchLibraryExportDocument,
  serializeExport,
  type ExportFormat,
  type ExportSource,
} from "@/utils/bookmark-export";
import type { NativeNode } from "@/utils/import-tree";
import { derivePopupAuthState } from "@/utils/popup-state";
import { SIGN_IN_URL } from "@/utils/sign-in-url";

const RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const MUTED = "text-neutral-500 dark:text-neutral-400";
const CARD =
  "rounded-xl border border-neutral-200 bg-white p-5 shadow-xs dark:border-neutral-800 dark:bg-neutral-900";
const OUTLINE_BUTTON = `inline-flex items-center justify-center gap-1.5 rounded-md border border-neutral-300 px-3 py-2 text-sm font-medium hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-800 ${RING}`;
const FILLED_BUTTON = `inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60 ${RING}`;

type ToolsTab = "export" | "audit";
type AuditSection = "duplicates" | "empty" | "sites" | "tracking" | "deep";

const FORMAT_OPTIONS: {
  id: ExportFormat;
  label: string;
  description: string;
}[] = [
  {
    id: "json",
    label: "JSON",
    description: "Structured backup with collections, tags, and metadata.",
  },
  {
    id: "html",
    label: "HTML (Netscape)",
    description: "Standard format for importing into browsers or other managers.",
  },
  {
    id: "csv",
    label: "CSV",
    description: "Spreadsheet-friendly table with formulas neutralized.",
  },
  {
    id: "markdown",
    label: "Markdown",
    description: "Readable link list grouped by collection or folder.",
  },
];

function initialTab(): ToolsTab {
  const param = new URLSearchParams(window.location.search).get("tab");
  return param === "audit" ? "audit" : "export";
}

function downloadFile(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Full-tab Tools page: Export bookmarks (bookmark.land library or native
 * browser bookmarks) and Read-only Browser bookmark audit. Local browser
 * tools work immediately without waiting for sign-in or network access.
 */
export function ToolsPage() {
  const { isLoaded, isSignedIn, userId } = useAuth();
  const convexAuth = useConvexAuth();
  const waitingForAuth = !isLoaded || (isSignedIn === true && convexAuth.isLoading);
  const stalled = useStalled(waitingForAuth);
  const authState = derivePopupAuthState({
    isLoaded,
    isSignedIn,
    stalled,
    convexAuth,
  });

  const [activeTab, setActiveTab] = useState<ToolsTab>(initialTab);
  const [nativeRoots, setNativeRoots] = useState<NativeNode[] | null | "error">(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let active = true;
    setNativeRoots(null);
    void browser.bookmarks
      .getTree()
      .then((tree) => {
        if (active) setNativeRoots((tree[0]?.children ?? []) as NativeNode[]);
      })
      .catch(() => {
        if (active) setNativeRoots("error");
      });
    return () => {
      active = false;
    };
  }, [reloadNonce]);

  const auditReport = useMemo(
    () => (Array.isArray(nativeRoots) ? analyzeBrowserBookmarks(nativeRoots) : null),
    [nativeRoots],
  );

  const selectTab = (tab: ToolsTab) => {
    setActiveTab(tab);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("tab", tab);
    window.history.replaceState(null, "", nextUrl);
  };

  return (
    <div className="min-h-screen bg-neutral-50 text-sm text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      <header className="border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img src="/icon/32.png" alt="" className="h-6 w-6 shrink-0" />
            <h1 className="text-base font-semibold">bookmark.land tools</h1>
          </div>
          <nav aria-label="Tools" className="flex gap-1.5">
            <button
              type="button"
              aria-pressed={activeTab === "export"}
              onClick={() => selectTab("export")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${RING} ${
                activeTab === "export"
                  ? "bg-primary text-primary-foreground"
                  : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
              }`}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Export bookmarks
            </button>
            <button
              type="button"
              aria-pressed={activeTab === "audit"}
              onClick={() => selectTab("audit")}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${RING} ${
                activeTab === "audit"
                  ? "bg-primary text-primary-foreground"
                  : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
              }`}
            >
              <SearchCheck className="h-4 w-4" aria-hidden="true" />
              Browser bookmark audit
            </button>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6">
        {activeTab === "export" ? (
          <ExportPanel
            authState={authState}
            userId={userId ?? null}
            nativeRoots={nativeRoots}
            browserCount={auditReport?.totalBookmarks ?? null}
            onReloadBrowser={() => setReloadNonce((n) => n + 1)}
          />
        ) : (
          <AuditPanel
            signedIn={authState === "signed-in"}
            nativeRoots={nativeRoots}
            report={auditReport}
            onReload={() => setReloadNonce((n) => n + 1)}
          />
        )}
      </main>
    </div>
  );
}

function LibraryCountBadge() {
  const summary = useQuery(api.subscriptions.getSubscriptionInfo, {});
  if (!summary) return null;
  return (
    <span className={`text-xs ${MUTED}`}>
      {summary.bookmarkCount.toLocaleString()}{" "}
      {summary.bookmarkCount === 1 ? "bookmark" : "bookmarks"}
    </span>
  );
}

function ExportPanel({
  authState,
  userId,
  nativeRoots,
  browserCount,
  onReloadBrowser,
}: {
  authState: "loading" | "stalled" | "signed-out" | "signed-in";
  userId: string | null;
  nativeRoots: NativeNode[] | null | "error";
  browserCount: number | null;
  onReloadBrowser: () => void;
}) {
  const convex = useConvex();
  const signedIn = authState === "signed-in";
  const [source, setSource] = useState<ExportSource>(signedIn ? "library" : "browser");
  const [userChoseSource, setUserChoseSource] = useState(false);
  const [format, setFormat] = useState<ExportFormat>("json");
  const [exporting, setExporting] = useState(false);
  const [progressCount, setProgressCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    filename: string;
    count: number;
    omittedCount: number;
    format: ExportFormat;
  } | null>(null);
  // Monotonic run token: cancelling or starting a new export invalidates any
  // older in-flight query loop so it can never download or touch state.
  const exportRunRef = useRef(0);

  // Default to bookmark.land library once auth resolves, unless the user already picked.
  useEffect(() => {
    if (!userChoseSource && signedIn) {
      setSource("library");
    } else if (!signedIn && source === "library") {
      setSource("browser");
    }
  }, [signedIn, userChoseSource, source]);

  // Invalidate any in-flight library export synchronously when auth changes
  // (cleanup runs before microtasks resume after React commits the change).
  useLayoutEffect(() => {
    exportRunRef.current += 1;
    setExporting(false);
    setProgressCount(null);
    return () => {
      exportRunRef.current += 1;
    };
  }, [signedIn, userId]);

  const chooseSource = (next: ExportSource) => {
    setUserChoseSource(true);
    setSource(next);
    setError(null);
    setNotice(null);
  };

  const handleExport = async () => {
    if (exporting) return;
    setError(null);
    setNotice(null);

    if (source === "browser") {
      if (!Array.isArray(nativeRoots)) {
        setError("Browser bookmarks are still loading.");
        return;
      }
      const doc = buildBrowserExport(nativeRoots);
      const serialized = serializeExport(doc, format);
      const filename = exportFileName("browser", format);
      downloadFile(serialized.content, serialized.mimeType, filename);
      setNotice({
        filename,
        count: doc.bookmarks.length,
        omittedCount: serialized.omittedCount,
        format,
      });
      return;
    }

    if (!signedIn) {
      setError("Sign in to bookmark.land to export your library.");
      return;
    }

    exportRunRef.current += 1;
    const runId = exportRunRef.current;
    const isCurrent = () => exportRunRef.current === runId;
    setExporting(true);
    setProgressCount(0);
    try {
      const doc = await fetchLibraryExportDocument({
        fetchCollections: () => convex.query(api.collections.list, {}),
        fetchPage: (cursor): Promise<FunctionReturnType<typeof api.bookmarks.list>> =>
          convex.query(api.bookmarks.list, {
            paginationOpts: { numItems: 200, cursor },
            sortBy: "newest",
          }),
        isCurrent,
        onProgress: (count) => {
          if (isCurrent()) setProgressCount(count);
        },
      });
      if (!doc || !isCurrent()) return;
      const serialized = serializeExport(doc, format);
      const filename = exportFileName("library", format);
      downloadFile(serialized.content, serialized.mimeType, filename);
      setNotice({
        filename,
        count: doc.bookmarks.length,
        omittedCount: serialized.omittedCount,
        format,
      });
    } catch {
      if (isCurrent()) {
        setError("Couldn't load your library for export. Check your connection and try again.");
      }
    } finally {
      if (isCurrent()) {
        setExporting(false);
        setProgressCount(null);
      }
    }
  };

  const browserUnavailable = source === "browser" && !Array.isArray(nativeRoots);

  return (
    <div className="flex flex-col gap-5">
      <section className={CARD} aria-labelledby="export-heading">
        <h2 id="export-heading" className="text-lg font-semibold">
          Export bookmarks
        </h2>
        <p className={`mt-1 ${MUTED}`}>
          Download a local copy of your bookmarks. Everything is formatted in your browser.
        </p>

        <fieldset className="mt-5">
          <legend className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Source
          </legend>
          <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition ${
                source === "library"
                  ? "border-primary bg-primary/5"
                  : "border-neutral-200 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800/50"
              } ${!signedIn ? "cursor-not-allowed opacity-65" : ""}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="export-source"
                    value="library"
                    checked={source === "library"}
                    disabled={!signedIn || exporting}
                    onChange={() => chooseSource("library")}
                    className="accent-primary"
                  />
                  bookmark.land library
                </span>
                {signedIn && (
                  <LibraryErrorBoundary fallback={() => null}>
                    <LibraryCountBadge />
                  </LibraryErrorBoundary>
                )}
              </span>
              <span className={`pl-5 text-xs ${MUTED}`}>
                {signedIn
                  ? "Bookmarks, collections, tags, and descriptions. Bookmark notes stay in bookmark.land; share tokens and account IDs are excluded."
                  : authState === "loading"
                    ? "Checking your bookmark.land session…"
                    : "Sign in to bookmark.land to export your library."}
              </span>
              {!signedIn && authState !== "loading" && (
                <a
                  href={SIGN_IN_URL}
                  target="_blank"
                  rel="noreferrer"
                  className={`mt-1 ml-5 inline-flex w-fit items-center gap-1 text-xs font-medium text-primary underline underline-offset-2 ${RING}`}
                >
                  Sign in to bookmark.land
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </label>

            <label
              className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition ${
                source === "browser"
                  ? "border-primary bg-primary/5"
                  : "border-neutral-200 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800/50"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="export-source"
                    value="browser"
                    checked={source === "browser"}
                    disabled={exporting}
                    onChange={() => chooseSource("browser")}
                    className="accent-primary"
                  />
                  Browser bookmarks
                </span>
                {browserCount !== null && (
                  <span className={`text-xs ${MUTED}`}>
                    {browserCount.toLocaleString()}{" "}
                    {browserCount === 1 ? "bookmark" : "bookmarks"}
                  </span>
                )}
              </span>
              <span className={`pl-5 text-xs ${MUTED}`}>
                Read-only copy of your browser&apos;s native bookmarks and folders. Works offline
                with no account needed.
              </span>
            </label>
          </div>
          {source === "browser" && nativeRoots === "error" && (
            <div className="mt-2 flex items-center gap-2">
              <StatusLine tone="error" role="alert" className="text-xs">
                Couldn&apos;t read your browser bookmarks.
              </StatusLine>
              <button type="button" onClick={onReloadBrowser} className={OUTLINE_BUTTON}>
                Retry
              </button>
            </div>
          )}
        </fieldset>

        <fieldset className="mt-5">
          <legend className="text-xs font-semibold uppercase tracking-wide text-neutral-600 dark:text-neutral-400">
            Format
          </legend>
          <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
            {FORMAT_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition ${
                  format === opt.id
                    ? "border-primary bg-primary/5"
                    : "border-neutral-200 hover:bg-neutral-50 dark:border-neutral-800 dark:hover:bg-neutral-800/50"
                }`}
              >
                <span className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="export-format"
                    value={opt.id}
                    checked={format === opt.id}
                    disabled={exporting}
                    onChange={() => {
                      setFormat(opt.id);
                      setNotice(null);
                    }}
                    className="accent-primary"
                  />
                  {opt.label}
                </span>
                <span className={`pl-5 text-xs ${MUTED}`}>{opt.description}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={exporting || browserUnavailable}
            onClick={() => void handleExport()}
            className={FILLED_BUTTON}
          >
            {exporting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Loading library… ({(progressCount ?? 0).toLocaleString()})
              </>
            ) : (
              <>
                <Download className="h-4 w-4" aria-hidden="true" />
                Download {format.toUpperCase()}
              </>
            )}
          </button>

          {exporting && (
            <button
              type="button"
              onClick={() => {
                exportRunRef.current += 1;
                setExporting(false);
                setProgressCount(null);
              }}
              className={OUTLINE_BUTTON}
            >
              Cancel
            </button>
          )}
        </div>

        {error && (
          <StatusLine tone="error" role="alert" className="mt-3 text-xs">
            {error}
          </StatusLine>
        )}

        {notice && (
          <div
            role="status"
            className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-medium">
                Downloaded {notice.filename} ({notice.count.toLocaleString()}{" "}
                {notice.count === 1 ? "bookmark" : "bookmarks"}).
              </p>
              {notice.omittedCount > 0 && (
                <p className="mt-0.5">
                  {notice.omittedCount.toLocaleString()} non-web{" "}
                  {notice.omittedCount === 1 ? "item" : "items"} (such as bookmarklets) were
                  omitted from {notice.format.toUpperCase()}. Choose JSON to keep them.
                </p>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function AuditPanel({
  signedIn,
  nativeRoots,
  report,
  onReload,
}: {
  signedIn: boolean;
  nativeRoots: NativeNode[] | null | "error";
  report: BookmarkAuditReport | null;
  onReload: () => void;
}) {
  const [section, setSection] = useState<AuditSection>("duplicates");

  if (nativeRoots === null) {
    return (
      <section className={CARD}>
        <p className={`flex items-center gap-2 ${MUTED}`}>
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          Analyzing your browser bookmarks…
        </p>
      </section>
    );
  }

  if (nativeRoots === "error" || !report) {
    return (
      <section className={CARD}>
        <StatusLine tone="error" role="alert">
          Couldn&apos;t read your browser bookmarks.
        </StatusLine>
        <button type="button" onClick={onReload} className={`mt-3 ${OUTLINE_BUTTON}`}>
          Retry
        </button>
      </section>
    );
  }

  const downloadJsonBackup = () => {
    const doc = buildBrowserExport(nativeRoots);
    const serialized = serializeExport(doc, "json");
    downloadFile(serialized.content, serialized.mimeType, exportFileName("browser", "json"));
  };

  const sectionTabs: { id: AuditSection; label: string; count: number }[] = [
    { id: "duplicates", label: "Duplicates", count: report.duplicateGroups.length },
    { id: "empty", label: "Empty folders", count: report.emptyFolders.length },
    { id: "sites", label: "Top sites", count: report.topSites.length },
    { id: "tracking", label: "Tracking URLs", count: report.trackingUrls.length },
    {
      id: "deep",
      label: "Deep & unsaveable",
      count: report.deepFolders.length + report.unsaveableItems.length,
    },
  ];

  const maxSiteCount = report.topSites[0]?.count ?? 1;

  return (
    <div className="flex flex-col gap-5">
      <section className={CARD} aria-labelledby="audit-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="audit-heading" className="text-lg font-semibold">
              Browser bookmark audit
            </h2>
            <p className={`mt-1 flex items-center gap-1.5 text-xs ${MUTED}`}>
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              Read-only analysis in your browser. Nothing is sent anywhere or modified.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onReload} className={OUTLINE_BUTTON}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Refresh
            </button>
            <button type="button" onClick={downloadJsonBackup} className={OUTLINE_BUTTON}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Backup JSON
            </button>
            {signedIn && (
              <button
                type="button"
                onClick={() =>
                  void browser.tabs.create({
                    url: browser.runtime.getURL("/import.html"),
                  })
                }
                className={FILLED_BUTTON}
              >
                <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Import to bookmark.land
              </button>
            )}
          </div>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <MetricCard
            label="Bookmarks"
            value={report.totalBookmarks.toLocaleString()}
            detail={`${report.totalFolders.toLocaleString()} ${report.totalFolders === 1 ? "folder" : "folders"}`}
          />
          <MetricCard
            label="Unique sites"
            value={report.uniqueSiteCount.toLocaleString()}
            detail={report.maxDepth > 0 ? `Max depth: ${report.maxDepth}` : "Flat"}
          />
          <MetricCard
            label="Duplicate copies"
            value={report.duplicateExtraCount.toLocaleString()}
            detail={`${report.duplicateGroups.length.toLocaleString()} ${report.duplicateGroups.length === 1 ? "group" : "groups"}`}
          />
          <MetricCard
            label="Empty folders"
            value={report.emptyFolders.length.toLocaleString()}
            detail="No bookmarks inside"
          />
          <MetricCard
            label="Tracking URLs"
            value={report.trackingUrls.length.toLocaleString()}
            detail="Contains utm / click IDs"
          />
        </dl>
      </section>

      <section className={CARD} aria-label="Audit details">
        <div role="group" aria-label="Audit findings" className="flex flex-wrap gap-1.5 border-b border-neutral-200 pb-3 dark:border-neutral-800">
          {sectionTabs.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={section === item.id}
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium ${RING} ${
                section === item.id
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                  : "bg-neutral-100 text-neutral-700 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-700"
              }`}
            >
              {item.label}
              <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[11px] dark:bg-white/15">
                {item.count.toLocaleString()}
              </span>
            </button>
          ))}
        </div>

        <div className="mt-4">
          {section === "duplicates" && (
            report.duplicateGroups.length === 0 ? (
              <p className={MUTED}>No duplicate bookmarks found.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {report.duplicateGroups.map((group) => (
                  <li
                    key={group.normalizedUrl}
                    className="rounded-lg border border-neutral-200 p-3 dark:border-neutral-800"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{group.site}</span>
                      <span className={`text-xs ${MUTED}`}>
                        {group.items.length} copies
                      </span>
                    </div>
                    <p className={`mt-0.5 break-all text-xs ${MUTED}`}>{group.normalizedUrl}</p>
                    <ul className="mt-2 space-y-1 border-t border-neutral-100 pt-2 text-xs dark:border-neutral-800">
                      {group.items.map((item, idx) => (
                        <li key={`${item.folderPath}-${idx}`} className="flex flex-wrap justify-between gap-2">
                          <span className="font-medium">{item.title}</span>
                          <span className={MUTED}>{item.folderPath}</span>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )
          )}

          {section === "empty" && (
            report.emptyFolders.length === 0 ? (
              <p className={MUTED}>No empty folders found.</p>
            ) : (
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {report.emptyFolders.map((folder, idx) => (
                  <li key={`${folder.path}-${idx}`} className="py-2 text-xs">
                    <span className="font-medium">{folder.name}</span>
                    <span className={`ml-2 ${MUTED}`}>{folder.path}</span>
                  </li>
                ))}
              </ul>
            )
          )}

          {section === "sites" && (
            report.topSites.length === 0 ? (
              <p className={MUTED}>No web bookmarks found.</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {report.topSites.map((entry) => (
                  <li key={entry.site} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium">{entry.site}</span>
                      <span className={MUTED}>
                        {entry.count.toLocaleString()}{" "}
                        {entry.count === 1 ? "bookmark" : "bookmarks"}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                      <div
                        className="h-full rounded-full bg-primary"
                        style={{ width: `${Math.max(4, Math.round((entry.count / maxSiteCount) * 100))}%` }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )
          )}

          {section === "tracking" && (
            report.trackingUrls.length === 0 ? (
              <p className={MUTED}>No bookmarks with known tracking parameters found.</p>
            ) : (
              <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {report.trackingUrls.map((item, idx) => (
                  <li key={`${item.url}-${idx}`} className="py-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium">{item.title}</span>
                      <span className={MUTED}>{item.folderPath}</span>
                    </div>
                    <p className={`mt-0.5 break-all ${MUTED}`}>{item.url}</p>
                    <p className="mt-1 text-amber-700 dark:text-amber-300">
                      Parameters: {item.removedParams.join(", ")}
                    </p>
                  </li>
                ))}
              </ul>
            )
          )}

          {section === "deep" && (
            report.deepFolders.length === 0 && report.unsaveableItems.length === 0 ? (
              <p className={MUTED}>
                All folders fit within bookmark.land&apos;s 5-level collection limit (including
                a new top-level import collection), and every bookmark has a saveable web address.
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {report.deepFolders.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold">
                      Folders deeper than 4 levels ({report.deepFolders.length})
                    </h3>
                    <p className={`mt-0.5 text-xs ${MUTED}`}>
                      Default Browser import places folders inside a new top-level Collection
                      (leaving 4 nested levels). Deeper folders flatten safely into their nearest
                      parent collection.
                    </p>
                    <ul className="mt-2 divide-y divide-neutral-200 dark:divide-neutral-800">
                      {report.deepFolders.map((folder, idx) => (
                        <li key={`${folder.path}-${idx}`} className="flex flex-wrap justify-between gap-2 py-2 text-xs">
                          <span className="font-medium">{folder.path}</span>
                          <span className={MUTED}>
                            Level {folder.depth} · {folder.bookmarkCount}{" "}
                            {folder.bookmarkCount === 1 ? "bookmark" : "bookmarks"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {report.unsaveableItems.length > 0 && (
                  <div>
                    <h3 className="text-xs font-semibold">
                      Non-web or overlong items ({report.unsaveableItems.length})
                    </h3>
                    <p className={`mt-0.5 text-xs ${MUTED}`}>
                      Browser-internal links, bookmarklets, or addresses longer than 2,048
                      characters cannot be saved to bookmark.land, though JSON export keeps them.
                    </p>
                    <ul className="mt-2 divide-y divide-neutral-200 dark:divide-neutral-800">
                      {report.unsaveableItems.map((item, idx) => (
                        <li key={`${item.folderPath}-${idx}`} className="py-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium">{item.title}</span>
                            <span className={MUTED}>
                              {item.reason === "too-long" ? "Over 2,048 chars" : "Non-web scheme"} ·{" "}
                              {item.folderPath}
                            </span>
                          </div>
                          <p className={`mt-0.5 break-all font-mono text-[11px] ${MUTED}`}>
                            {item.url.length > 160 ? `${item.url.slice(0, 160)}…` : item.url}
                          </p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </section>
    </div>
  );
}

function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded-lg border border-neutral-200 bg-neutral-50 p-3 dark:border-neutral-800 dark:bg-neutral-950">
      <dt className={`text-xs ${MUTED}`}>{label}</dt>
      <dd className="mt-1 text-xl font-semibold tabular-nums">{value}</dd>
      <dd className={`mt-0.5 text-xs ${MUTED}`}>{detail}</dd>
    </div>
  );
}
