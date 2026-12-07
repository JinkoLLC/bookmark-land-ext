import { useEffect, useMemo, useState } from "react";
import { useAction, useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@convex/api";
import type { Id } from "@convex/dataModel";
import { browser } from "wxt/browser";
import { Download, ExternalLink, Layers, Link2, SearchCheck } from "lucide-react";
import { LibraryErrorBoundary } from "@/components/library-error-boundary";
import { useCopyState } from "@/components/qr-view";
import type { PageTab } from "@/components/short-link-view";
import { StatusLine } from "@/components/status-line";
import { ViewHeader } from "@/components/view-header";
import { MORE_BELOW, useScrollMore } from "@/hooks/use-scroll-more";
import { formatMarkdownLink, stripTrackingParams } from "@/utils/clean-url";
import { copyText } from "@/utils/clipboard";
import {
  destinationArgFor,
  importReadiness,
  type ImportDestination,
} from "@/utils/import-destination";
import { formatCount, importLinks, reachedPlanLimit, type ImportResult } from "@/utils/import-result";
import { openTabsCollectionName, prepareOpenTabs, type PreparedOpenTabs } from "@/utils/open-tabs";
import { buildCollectionOptions, livePageCounts, type CollectionFeed } from "@/utils/organize";

const RING =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const MUTED = "text-neutral-500 dark:text-neutral-400";
const SECTION =
  "flex flex-col gap-2 rounded-lg border border-neutral-200 p-2.5 dark:border-neutral-800";
const OUTLINE = `rounded-md border border-neutral-300 px-2.5 py-1.5 text-xs font-medium hover:bg-neutral-50 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-800 ${RING}`;
const FILLED = `rounded-md bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-60 ${RING}`;
const INPUT = `w-full rounded-md border border-neutral-300 bg-white px-2.5 py-1.5 text-xs text-neutral-900 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100 ${RING}`;

const TAB_READS = {
  collections: { query: api.collections.list, args: {} },
  feeds: { query: api.userPages.collectionFeeds, args: {} },
  plan: { query: api.subscriptions.getSubscriptionInfo, args: {} },
};

function openToolsPage(tab: "export" | "audit") {
  void browser.tabs.create({
    url: browser.runtime.getURL(`/tools.html?tab=${tab}`),
  });
  window.close();
}

/**
 * In-popup Tools view: quick local page utilities (works signed out or offline),
 * Save all open tabs (when signed in), and links to the full-tab Export and
 * Browser bookmark audit tools.
 */
export function ToolsView({
  tab,
  signedIn,
  onBack,
}: {
  tab: PageTab | null | undefined;
  signedIn: boolean;
  onBack: () => void;
}) {
  const scroll = useScrollMore();

  return (
    <>
      <ViewHeader title="Tools" id="tools-heading" onBack={onBack} focusOnOpen />
      <main
        ref={scroll.ref}
        aria-labelledby="tools-heading"
        tabIndex={scroll.overflows ? 0 : undefined}
        className={`min-h-0 flex-1 scroll-py-2 overflow-y-auto focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${scroll.more ? MORE_BELOW : ""}`}
      >
        <div className="flex flex-col gap-2.5 p-3">
          {tab && <CleanLinkCard tab={tab} />}

          {signedIn && <SaveOpenTabsSection />}

          <section className={SECTION} aria-labelledby="tools-library-heading">
            <h2 id="tools-library-heading" className="text-xs font-semibold">
              Export and audit
            </h2>
            <p className={`text-xs ${MUTED}`}>
              Opens in a full tab so downloads and reports have room. Your browser bookmarks are
              never modified.
            </p>
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => openToolsPage("export")}
                className={`flex items-center justify-between text-left ${OUTLINE}`}
              >
                <span className="flex items-center gap-2">
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Export bookmarks
                    <span className={`block font-normal ${MUTED}`}>
                      JSON, HTML, CSV, or Markdown
                    </span>
                  </span>
                </span>
                <ExternalLink className={`h-3.5 w-3.5 shrink-0 ${MUTED}`} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => openToolsPage("audit")}
                className={`flex items-center justify-between text-left ${OUTLINE}`}
              >
                <span className="flex items-center gap-2">
                  <SearchCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Browser bookmark audit
                    <span className={`block font-normal ${MUTED}`}>
                      Duplicates, empty folders, and top sites
                    </span>
                  </span>
                </span>
                <ExternalLink className={`h-3.5 w-3.5 shrink-0 ${MUTED}`} aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </main>
    </>
  );
}

function CleanLinkCard({ tab }: { tab: PageTab }) {
  const { cleanUrl, removedParams } = useMemo(() => stripTrackingParams(tab.url), [tab.url]);
  const markdown = useMemo(
    () => formatMarkdownLink(tab.title || tab.url, cleanUrl),
    [tab.title, tab.url, cleanUrl],
  );
  const [urlCopy, setUrlCopy] = useCopyState();
  const [mdCopy, setMdCopy] = useCopyState();

  const copyAddress = () => {
    setUrlCopy("idle");
    void copyText(cleanUrl).then((ok) => setUrlCopy(ok ? "copied" : "failed"));
  };
  const copyMarkdown = () => {
    setMdCopy("idle");
    void copyText(markdown).then((ok) => setMdCopy(ok ? "copied" : "failed"));
  };

  const removedPreview =
    removedParams.length <= 3
      ? removedParams.join(", ")
      : `${removedParams.slice(0, 3).join(", ")} +${removedParams.length - 3} more`;

  return (
    <section className={SECTION} aria-labelledby="clean-link-heading">
      <h2 id="clean-link-heading" className="flex items-center gap-1.5 text-xs font-semibold">
        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
        This page
      </h2>
      <p className={`text-xs ${MUTED}`}>
        {removedParams.length > 0
          ? `Removed ${removedParams.length} tracking ${removedParams.length === 1 ? "parameter" : "parameters"} (${removedPreview}).`
          : "No tracking parameters found on this page."}
      </p>
      <div className="flex gap-1.5">
        <button type="button" onClick={copyAddress} className={`flex-1 ${OUTLINE}`}>
          {urlCopy === "copied"
            ? "Copied"
            : removedParams.length > 0
              ? "Copy clean URL"
              : "Copy address"}
        </button>
        <button type="button" onClick={copyMarkdown} className={`flex-1 ${OUTLINE}`}>
          {mdCopy === "copied" ? "Copied" : "Copy Markdown"}
        </button>
      </div>
      <span role="status" className="sr-only">
        {urlCopy === "copied" || mdCopy === "copied" ? "Copied to clipboard" : ""}
      </span>
      {(urlCopy === "failed" || mdCopy === "failed") && (
        <StatusLine tone="error" role="alert" className="text-xs">
          Couldn&apos;t copy to clipboard.
        </StatusLine>
      )}
    </section>
  );
}

function SaveOpenTabsSection() {
  const [attempt, setAttempt] = useState(0);
  const [defaultName] = useState(() => openTabsCollectionName(new Date()));
  const [destination, setDestination] = useState<ImportDestination>({ kind: "imported" });
  return (
    <LibraryErrorBoundary
      key={attempt}
      fallback={(retry) => (
        <section className={SECTION} aria-label="Save open tabs">
          <h2 className="flex items-center gap-1.5 text-xs font-semibold">
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Save open tabs
          </h2>
          <StatusLine tone="error" role="alert" className="text-xs">
            Couldn&apos;t load your collections.
          </StatusLine>
          <button type="button" onClick={retry} className={OUTLINE}>
            Retry
          </button>
        </section>
      )}
    >
      <SaveOpenTabsCard
        defaultName={defaultName}
        destination={destination}
        onDestinationChange={setDestination}
        onRetryReads={() => setAttempt((n) => n + 1)}
      />
    </LibraryErrorBoundary>
  );
}

function SaveOpenTabsCard({
  defaultName,
  destination,
  onDestinationChange,
  onRetryReads,
}: {
  defaultName: string;
  destination: ImportDestination;
  onDestinationChange: (next: ImportDestination) => void;
  onRetryReads: () => void;
}) {
  const [prepared, setPrepared] = useState<PreparedOpenTabs | null | "error">(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const importTree = useAction(api.importTree.importTree);
  const reads = useQueries(TAB_READS);

  const collectionsData = reads.collections instanceof Error ? undefined : reads.collections;
  const feedsData =
    reads.feeds instanceof Error ? undefined : (reads.feeds as CollectionFeed[] | undefined);
  const planData = reads.plan instanceof Error ? undefined : reads.plan;

  const collectionsState =
    collectionsData !== undefined
      ? "ready"
      : reads.collections instanceof Error
        ? "failed"
        : "loading";
  const feedsState =
    feedsData !== undefined
      ? "ready"
      : reads.feeds instanceof Error
        ? "failed"
        : "loading";

  const options = useMemo(
    () => (collectionsData ? buildCollectionOptions(collectionsData) : []),
    [collectionsData],
  );
  const pageCounts = useMemo(() => livePageCounts(feedsData), [feedsData]);

  // `{ type: "create", name }` reuses an existing top-level Collection with
  // the same name, so resolve any top-level collision before checking readiness
  // and live-Page exposure.
  const trimmedNewName =
    destination.kind === "new"
      ? destination.name.trim()
      : destination.kind === "imported"
        ? defaultName.trim()
        : "";
  const matchingTopLevel = useMemo(() => {
    if (!trimmedNewName) return undefined;
    const target = trimmedNewName.toLowerCase();
    return options.find((opt) => opt.depth === 0 && opt.name.trim().toLowerCase() === target);
  }, [options, trimmedNewName]);

  const effectiveDestination: ImportDestination = matchingTopLevel
    ? { kind: "existing", id: matchingTopLevel.id }
    : destination;

  useEffect(() => {
    let active = true;
    void browser.tabs
      .query({ currentWindow: true })
      .then((tabs) => {
        if (active) setPrepared(prepareOpenTabs(tabs));
      })
      .catch(() => {
        if (active) setPrepared("error");
      });
    return () => {
      active = false;
    };
  }, []);

  const collisionCheckPending =
    (destination.kind === "new" || destination.kind === "imported") &&
    trimmedNewName.length > 0 &&
    collectionsState !== "ready";

  const readiness = collisionCheckPending
    ? {
        ready: false as const,
        reason:
          collectionsState === "failed"
            ? "Couldn't load your collections to check for a matching name."
            : "Checking your collections…",
        waiting: collectionsState === "loading",
      }
    : importReadiness({
        destination: effectiveDestination,
        collections: collectionsState === "ready" ? options : collectionsState,
        livePages: feedsState,
        plan: "ready",
        selection:
          prepared && prepared !== "error" && prepared.saveableCount > 0
            ? "some"
            : "nothing-importable",
      });

  const existingLivePages =
    effectiveDestination.kind === "existing" && effectiveDestination.id
      ? (pageCounts.get(effectiveDestination.id) ?? 0)
      : 0;

  const selectedValue =
    destination.kind === "imported"
      ? "__default__"
      : destination.kind === "new"
        ? "__new__"
        : destination.id ?? "";

  const handleDestinationChange = (value: string) => {
    setSaveError(null);
    if (value === "__default__") {
      onDestinationChange({ kind: "imported" });
    } else if (value === "__new__") {
      onDestinationChange({ kind: "new", name: "" });
    } else {
      onDestinationChange({ kind: "existing", id: value });
    }
  };

  const handleSave = async () => {
    if (!prepared || prepared === "error" || !readiness.ready || saving) return;
    const destArg = destinationArgFor(effectiveDestination, defaultName);
    if (!destArg) return;
    setSaving(true);
    setSaveError(null);
    try {
      const response: FunctionReturnType<typeof api.importTree.importTree> = await importTree({
        folders: [],
        bookmarks: prepared.bookmarks,
        destination:
          destArg.type === "collection"
            ? { type: "collection", id: destArg.id as Id<"collections"> }
            : destArg,
      });
      setResult(response);
    } catch {
      setSaveError("Couldn't save open tabs. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  if (result) {
    const { primaryPath } = importLinks(result);
    const destUrl = `${import.meta.env.WXT_WEB_APP_URL}${primaryPath}`;
    const planLimit = reachedPlanLimit(result, planData);
    const parts: string[] = [];
    if (result.imported > 0) parts.push(`${formatCount(result.imported)} saved`);
    if (result.restored > 0) parts.push(`${formatCount(result.restored)} restored`);
    if (result.duplicates > 0) parts.push(`${formatCount(result.duplicates)} already in library`);
    if (result.skipped > 0) parts.push(`${formatCount(result.skipped)} skipped`);
    const heading =
      result.imported === 0 && result.restored === 0
        ? result.skipped > 0
          ? "No open tabs saved"
          : "Open tabs already saved"
        : "Open tabs saved";

    return (
      <section className={SECTION} aria-labelledby="save-tabs-heading">
        <h2 id="save-tabs-heading" className="flex items-center gap-1.5 text-xs font-semibold">
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          {heading}
        </h2>
        <p className="text-xs">
          {parts.length > 0 ? `${parts.join(", ")}.` : "All open tabs were already in your library."}
        </p>
        {planLimit !== null && (
          <StatusLine tone="error" role="alert" className="text-xs">
            Your library is at its {formatCount(planLimit)}-bookmark limit.
          </StatusLine>
        )}
        <button
          type="button"
          onClick={() => {
            void browser.tabs.create({ url: destUrl });
            window.close();
          }}
          className={OUTLINE}
        >
          Open collection in bookmark.land
        </button>
      </section>
    );
  }

  return (
    <section className={SECTION} aria-labelledby="save-tabs-heading">
      <h2 id="save-tabs-heading" className="flex items-center gap-1.5 text-xs font-semibold">
        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
        Save open tabs
      </h2>

      {prepared === null && <p className={`text-xs ${MUTED}`}>Checking tabs in this window…</p>}
      {prepared === "error" && (
        <StatusLine tone="error" role="alert" className="text-xs">
          Couldn&apos;t read the open tabs in this window.
        </StatusLine>
      )}
      {prepared && prepared !== "error" && (
        <>
          <p className={`text-xs ${MUTED}`}>
            {prepared.saveableCount === 0
              ? "No saveable web pages open in this window."
              : `${prepared.saveableCount} ${prepared.saveableCount === 1 ? "web page" : "web pages"} in this window.`}
            {(prepared.duplicateTabCount > 0 || prepared.unsupportedCount > 0) && (
              <>
                {" "}
                {[
                  prepared.duplicateTabCount > 0
                    ? `${prepared.duplicateTabCount} duplicate`
                    : null,
                  prepared.unsupportedCount > 0
                    ? `${prepared.unsupportedCount} browser-only`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" and ")}{" "}
                skipped.
              </>
            )}
          </p>

          {prepared.saveableCount > 0 && (
            <>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium">Collection</span>
                <select
                  value={selectedValue}
                  onChange={(event) => handleDestinationChange(event.target.value)}
                  className={INPUT}
                >
                  <option value="__default__">New: {defaultName}</option>
                  <option value="__new__">New collection…</option>
                  {options.length > 0 && (
                    <optgroup label="Existing collections">
                      {options.map((opt) => {
                        const prefix = opt.depth > 0 ? `${"— ".repeat(opt.depth)}` : "";
                        const liveCount = pageCounts.get(opt.id) ?? 0;
                        const suffix = liveCount > 0 ? " (live Page)" : "";
                        return (
                          <option key={opt.id} value={opt.id}>
                            {prefix}
                            {opt.name}
                            {suffix}
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                </select>
              </label>

              {destination.kind === "new" && (
                <label className="flex flex-col gap-1 text-xs">
                  <span className="sr-only">New collection name</span>
                  <input
                    type="text"
                    value={destination.name}
                    onChange={(event) =>
                      onDestinationChange({ kind: "new", name: event.target.value })
                    }
                    placeholder="Collection name"
                    maxLength={100}
                    className={INPUT}
                  />
                </label>
              )}

              {existingLivePages > 0 && (
                <p
                  role="note"
                  className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  This collection is shown on{" "}
                  {existingLivePages === 1 ? "a live Page" : `${existingLivePages} live Pages`}.
                  Saving these tabs will publish them there.
                </p>
              )}

              <p className={`text-xs ${MUTED}`}>
                Sends these tabs&apos; addresses and titles to bookmark.land. Already-saved
                bookmarks are skipped.
              </p>

              <button
                type="button"
                disabled={saving || !readiness.ready}
                onClick={() => void handleSave()}
                className={FILLED}
              >
                {saving
                  ? "Saving…"
                  : `Save ${prepared.saveableCount} ${prepared.saveableCount === 1 ? "tab" : "tabs"}`}
              </button>

              {!readiness.ready && (
                <div className="flex items-center justify-between gap-2">
                  <p className={`text-xs ${MUTED}`}>
                    {effectiveDestination.kind === "existing" && feedsState === "loading"
                      ? "Checking whether this collection is on a live Page…"
                      : effectiveDestination.kind === "existing" && feedsState === "failed"
                        ? "Couldn't check whether this collection is on a live Page."
                        : effectiveDestination.kind === "existing" && collectionsState === "failed"
                          ? "Couldn't load your collections. Retry or save into a new collection."
                          : readiness.reason}
                  </p>
                  {((effectiveDestination.kind === "existing" &&
                    (feedsState === "failed" || collectionsState === "failed")) ||
                    (collisionCheckPending && collectionsState === "failed")) && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={onRetryReads}
                      className={`shrink-0 ${OUTLINE}`}
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
              {saveError && (
                <StatusLine tone="error" role="alert" className="text-xs">
                  {saveError}
                </StatusLine>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
