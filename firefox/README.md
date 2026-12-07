# bookmark.land for Firefox

Manifest V3 extension (WXT + React + Tailwind v4). Capture-first: it saves
pages into bookmark.land and never writes to the native browser bookmark
tree ([ADR-0001](../docs/adr/0001-capture-first-no-native-sync.md)).

## Setup

```bash
cd firefox
cp .env.example .env   # fill in values (see comments in the file)
npm ci                 # also runs `wxt prepare` (generates .wxt/)
```

## Develop / build / verify

```bash
npm run dev       # dev mode with HMR (opens a Firefox profile)
npm run build     # production build → .output/firefox-mv3/
npm run compile   # type-check (tsc --noEmit)
npm run lint      # eslint
npm run test      # vitest unit tests
```

Load temporarily: `about:debugging#/runtime/this-firefox` → "Load Temporary
Add-on…" → select `firefox/.output/firefox-mv3/manifest.json`.

## Environment and production links

All extension links to the web app come from build-time WXT env vars.
Local development uses `firefox/.env`, where `WXT_WEB_APP_URL` normally points
at `http://localhost:3000`. A production/store build must use production env
values so the same buttons point at `https://bookmark.land` instead.

For production packaging:

```bash
cd firefox
cp .env.production.example .env.production # fill Clerk production values
npm run package:store
```

`package:store` is the only release packaging command. It validates the
production endpoints and Clerk key, runs WXT's Firefox zip command (producing
both the extension ZIP and the AMO sources ZIP), and inspects the manifest
inside the resulting ZIP (audited permissions, `incognito: "not_allowed"`,
`browser_specific_settings.gecko`, `sidebar_action`, numeric version, no local
URLs) before accepting it.

### Reproducing the AMO build from the sources ZIP

WXT writes the contents of `firefox/` at the root of the `-sources.zip` archive
and omits dotfiles. To reproduce the submitted extension ZIP from an extracted
`-sources.zip`, use Node.js 24 (24.22.1 or newer) from the extracted directory:

```bash
npm ci
WXT_WEB_APP_URL=https://bookmark.land \
WXT_CONVEX_URL=https://convex.bookmark.land \
WXT_CLERK_FRONTEND_API=https://clerk.bookmark.land \
WXT_CLERK_SYNC_HOST=https://clerk.bookmark.land \
WXT_CLERK_PUBLISHABLE_KEY=pk_live_Y2xlcmsuYm9va21hcmsubGFuZCQ \
  npm run package:store
```

All five variables are public client-side identifiers that ship inside the
built extension (none are secrets). The rebuilt package is written to
`.output/bookmark-land-ext-firefox-<version>-firefox.zip`.

Important production values:

- `WXT_WEB_APP_URL=https://bookmark.land` controls sign-in, dashboard,
  settings, and collection-note links.
- `WXT_CONVEX_URL=https://convex.bookmark.land` points at the production Convex
  deployment.
- `WXT_CLERK_SYNC_HOST=https://clerk.bookmark.land` is where the extension
  reads the Clerk session from. Production Clerk keeps the `__client` cookie on
  its Frontend API domain, not on the web app, so syncing from
  `https://bookmark.land` leaves the extension signed out.
- `WXT_CLERK_FRONTEND_API` and `WXT_CLERK_PUBLISHABLE_KEY` come from the Clerk
  production instance's API keys screen.

The WXT manifest also uses `WXT_WEB_APP_URL` as `homepage_url`, so a build fails
if the value is missing. If a locally loaded build still opens localhost, it was
built with the dev `.env`; rebuild after adding `firefox/.env.production`.

## Save entry points

The extension is capture-first: every save creates or updates a bookmark.land
bookmark and never writes to Firefox's native bookmark tree. The toolbar popup
uses a two-step Quick save flow: opening it checks whether the active page is
already in your library, and an unsaved page is only written after you click
**Save to bookmark.land**. The keyboard shortcut and context menus save
directly.

You can save from:

- The toolbar popup for the active web page, then **Save to bookmark.land**.
- The keyboard shortcut (`Alt+Shift+S` on Windows/Linux, `Option+Shift+S`
  on macOS; chosen to avoid colliding with Firefox Screenshots' `Ctrl/Cmd+Shift+S`)
  saves the active page immediately, then opens the popup for organizing. Users
  can rebind it in `about:addons` → gear icon → **Manage Extension Shortcuts**.
- Right-click context menus on supported `http`/`https` pages and links:
  "Save to bookmark.land" for the current page and "Save link to
  bookmark.land" for a link target.

The manifest includes the `contextMenus` permission so the right-click save
entries can be registered. Context-menu saves run silently when you are signed
in; failures are surfaced in the popup for retry.

## Browser import

Signed-in users can start a browser bookmark import from the popup's
"Import browser bookmarks" button. The button opens a full-page preview wizard
that reads the native browser bookmark tree, lets users include or exclude
folders, choose the import destination, and then copies the selected bookmarks
into bookmark.land Collections.
The extension reads native bookmarks with the browser bookmarks permission and
calls the authenticated Convex action `api.importTree.importTree`; it never
writes back to the native bookmark tree.

In Firefox, Browser import is started directly from the popup's "Import browser
bookmarks" button (Firefox does not support `externally_connectable` from web
pages, and the extension does not inject content scripts).

The destination picker defaults to a top-level `Imported Bookmarks` Collection,
creating it if needed and reusing the active Collection on later imports.
Users can also import at the top level of their library, under an existing
Collection, or into a newly named top-level Collection.

The action accepts the structured tree payload produced by the extension:

```ts
{
  folders: Array<{
    key: string;
    name: string;
    parentKey?: string;
  }>;
  bookmarks: Array<{
    url: string;
    title?: string;
    folderKey?: string;
  }>;
  destination?:
    | { type: "root" }
    | { type: "create"; name: string }
    | { type: "collection"; id: Id<"collections"> };
}
```

`folders` must be ordered parents before children. `bookmarks` are submitted in
the browser tree's depth-first order, which is also the order used when account
capacity is consumed. Folder keys are request-local identifiers; bookmark
`folderKey` values point at those folders.

`destination` controls where the imported tree attaches. Omit it or pass
`{ type: "root" }` to import at the library root. Pass
`{ type: "create", name }` to create or reuse a top-level Collection by name, or
`{ type: "collection", id }` to import under an existing active Collection.
Top-level payload folders and bookmarks without a `folderKey` attach under the
resolved destination.

The server enforces defensive input bounds of 5,000 folders and 60,000
bookmarks per call. Collections can be nested up to five levels; the extension
preview should flatten deeper native folders before import, and the server
still enforces the collection depth limit. Unknown folder parents attach under
the resolved destination instead of failing the import.

The import can be re-run safely. Duplicate skipping is always enabled for
browser import, so active duplicate URLs are counted as duplicates and skipped,
while matching trashed bookmarks are restored. Only net-new bookmark inserts
consume account capacity; restored and duplicate bookmarks do not. If capacity
runs out, remaining net-new bookmarks are counted as skipped. The response
summarizes the run:

```ts
{
  total: number;
  imported: number;
  restored: number;
  duplicates: number;
  skipped: number;
  limit: number;
}
```

## Library panel

When you are signed in, the popup includes a "Library panel" button that
opens Firefox's sidebar for bookmark.land (`sidebar_action`). The panel lets you browse all
bookmarks or filter by collection without leaving the current tab. Collection
expansion state is shared with the web app sidebar, and bookmark rows open in
new tabs.

For Pro/Business accounts, selected collections show their note inline. Notes
can be viewed, added, and edited directly in the sidebar with the same basic
rich-text schema as the web editor: bold, italic, headings, bullet/numbered
lists, checklists, and links. The full web editor remains available from the
"Open in bookmark.land" / bookmark.land links for larger editing sessions.

The manifest declares `sidebar_action` (with `open_at_install: false`) so the
popup can open and host the Library panel.

## Saved-page indicator and editing

When you are signed in, the extension checks the active tab's web URL against
your bookmark.land library. Already-saved pages show a green box with a white
check on the toolbar icon. When a saved page's Site is flagged Vulnerable or
End-of-life, the badge is a red box with a white "!" instead (`utils/badge.ts`;
the Site lookup runs only for saved pages, whose Site is already in the
library). Unsupported pages and signed-out sessions keep the badge clear.
The badge updates on tab changes, URL changes, page load completion, and after
the popup saves or updates the page.

Opening the popup on a page that is already in your library does not create a
duplicate bookmark. The popup reports that the page is already saved and opens
the same organize controls for the existing bookmark, so collection, tag, and
favorite changes apply to the saved item.

The collection picker also creates collections: type a name that no collection
has, then choose **New collection** (top level) or **New subcollection** (inside
the bookmark's current collection). The bookmark moves into the new collection.
Press Enter when nothing matches to create a top-level one.

## Short link and QR code

On any `http`/`https` page the popup has two more buttons, after the save
controls. Each opens a view that replaces the popup's content; Back (or
Escape, where the browser passes it on) returns to the button that opened it.

- **QR code** draws a plain QR code of the page's address in the browser
  (`utils/qr-encode.ts`, an encoder written here, so there is no QR
  dependency; error correction M). Nothing is sent or stored, it isn't
  tracked, and it works signed out. Copy image and Download PNG give a
  1024 px PNG; Download SVG the vector.
- **Short link** (signed in) creates a `bkmk.to/<ending>` short link for the
  page with `api.shortLinks.create`, copies it, and shows its tracked QR code
  (the short link plus `?qr`, which the redirect counts as a scan). A page
  that already has a short link gets that one back instead of a new one.

What is sent when: opening the popup loads the allowance
(`api.shortLinks.usage`), and opening the Short link view loads the account's
short links (`api.shortLinks.list`). Neither request carries the page's
address; the popup compares the list with the address itself, by exact match
of `new URL(address).href`. Only **Create short link** sends the address. A
short link uses the month's allowance and deleting it doesn't give that back,
so nothing is created without that click, and a creation is never sent twice:
while one is unanswered the popup keeps a record in `storage.session`, and if
the popup closed before the answer it asks before creating again. Addresses
the server always refuses (a user name or password in it, an IP address, a
host without a dot, a `bkmk.to` address, more than 2,048 characters) are
refused in the popup and never sent. A short link created on a saved page is
attached to that Bookmark.

No permission was added. Copying uses the page's own Clipboard API from the
click, downloads are ordinary `<a download>` links, and the record uses the
`storage` permission the extension already had.

## Tools

The popup includes a **Tools** view (available signed in, signed out, offline,
or if a library read fails) and a full-tab `/tools.html` page:

- **This page (clean address and Markdown)** strips known tracking parameters
  (`shared/tracking-params.json`) without rewriting retained query values and
  formats CommonMark links. Runs locally with no account needed.
- **Save open tabs** (signed in) collects unique saveable tabs from the current
  window and sends their addresses and titles to bookmark.land via
  `api.importTree.importTree` when you click **Save**. When an existing
  collection is selected, it checks `api.userPages.collectionFeeds` first and
  warns before publishing to a live Page.
- **Export bookmarks** downloads a local copy of either your bookmark.land
  library (when signed in; bookmarks, collections, tags, and descriptions,
  excluding share tokens, account IDs, and bookmark notes) or your browser's
  native bookmarks (read-only, works signed out) as JSON, Netscape HTML, CSV
  (with formula neutralization), or Markdown.
- **Browser bookmark audit** is a read-only local analysis of your browser's
  native bookmarks (duplicates, empty folders, top Sites, tracking URLs, deep
  folders that flatten on default Browser import, and unsaveable items).

No new permissions were added; all downloads use local `Blob` links and native
browser bookmarks remain strictly read-only ([ADR-0001](../docs/adr/0001-capture-first-no-native-sync.md)).

## Site security label

The popup and the Library panel show the web app's Site security level
(Vulnerable, End-of-life, Possibly affected) for flagged Sites, through the
same `api.siteSecurity.flaggedSites` query as the web badge
(`components/site-risk.tsx`). The popup looks up the active page's Site when
it opens, saved or not; the panel looks up the Sites of the rows on screen.
Clicking a row's shield slides open a closable box under it with the level,
what it means, the software found and its known issues, and the last check,
from `api.siteSecurity.siteDetail` (loaded only while open; one box at a
time). The full explanation stays in the web app (`/help/site-security`).
Per [ADR-0002](../docs/adr/0002-site-security-passive-only.md) this only runs signed in.

## First run and uninstall

Installing opens `https://bookmark.land/extension/welcome` once (pin the
icon, sign in, how to save); uninstalling opens
`https://bookmark.land/extension/uninstalled`. Clerk's Solana wallet screen is replaced by a stub at
build time (`wxt.config.ts` alias, guarded by `utils/clerk-ui-stub.test.ts`)
so no unused Web3 code ships in the package.

## Privacy disclosure

The Add-ons for Firefox (AMO) listing links to `https://bookmark.land/extension/privacy`,
which lists every permission and what the extension sends to bookmark.land, and
`browser_specific_settings.gecko.data_collection_permissions` declares the
required data collection categories (`authenticationInfo`, `bookmarksInfo`,
`browsingActivity`) and optional `technicalAndInteraction` (used only to attach
the browser/extension version string to user-submitted feedback when granted).
The manifest sets `incognito: "not_allowed"` so the extension never runs in
private windows.
The popup footer repeats the one automatic browsing-activity use (the saved-page badge
looks the active tab's URL up in the user's library), and says that creating
a short link stores the page's address with it. **Save open tabs** discloses
before saving that it sends the eligible open tabs' addresses and titles to
bookmark.land on click. Any permission or data-sending change must update that
page and the popup note too, so call it out in the pull request.

## Auth model

Signing into bookmark.land on the web signs the extension in automatically:
`ClerkProvider` syncs the session from Clerk (`syncHost`: the Frontend API
origin `clerk.bookmark.land` in production, where Clerk keeps the `__client`
cookie), and Convex queries authenticate with a Clerk JWT (template `convex`), the same
way the web app does. Signed out, the popup only
offers a sign-in button that opens the web app's sign-in page — no
credentials are ever entered in the extension.

Signed in, the popup header shows who is signed in, and the account button
(the user's initial) opens a menu with Account settings and Sign out. There
is no separate extension session, so Sign out ends the bookmark.land session
in this browser (website and extension together), and the menu says so.

Send feedback (popup footer and account menu) opens a small form that goes
through the same `productFeedback.submit` action as bookmark.land/feedback.
It sends the message and its type; the browser description tagged
`bookmark.land-extension/<version>` is attached only when Firefox grants the
optional `technicalAndInteraction` data collection permission, and the address
of the page you are on is never sent.

## Add-on ID

The manifest sets `browser_specific_settings.gecko.id` to
`contact@bookmark.land` and `strict_min_version` to `149.0`. Both development
and AMO builds keep this Gecko add-on ID.
