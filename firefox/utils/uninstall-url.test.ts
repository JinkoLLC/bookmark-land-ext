import { beforeEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  setUninstallURL: vi.fn(async (_url: string) => undefined),
}));

vi.mock("convex/browser", () => ({
  ConvexHttpClient: class {
    setAuth() {}
    query() {
      return Promise.resolve(null);
    }
  },
}));

vi.mock("wxt/browser", () => {
  const event = () => ({ addListener: () => {} });
  return {
    browser: {
      runtime: {
        sendMessage: async () => undefined,
        getURL: (path: string) => `moz-extension://test-id${path}`,
        getManifest: () => ({ version: "9.9.9" }),
        onMessage: { addListener: () => {}, removeListener: () => {} },
        onInstalled: event(),
        setUninstallURL: fake.setUninstallURL,
      },
      cookies: { getAll: async () => [], onChanged: event() },
      tabs: { query: async () => [], onActivated: event(), onUpdated: event(), create: vi.fn() },
      action: { setBadgeText: async () => {} },
      storage: { session: { get: async () => ({}), remove: async () => {}, set: async () => {} } },
      contextMenus: { onClicked: event(), create: () => {} },
      commands: { onCommand: event() },
    },
  };
});

describe("background lifecycle", () => {
  beforeEach(async () => {
    vi.resetModules();
    fake.setUninstallURL.mockClear();
    vi.stubEnv("WXT_CLERK_FRONTEND_API", "https://clerk.example.test");
    vi.stubEnv("WXT_CLERK_SYNC_HOST", "https://app.example.test");
    vi.stubEnv("WXT_CONVEX_URL", "https://convex.example.test");
    vi.stubEnv("WXT_WEB_APP_URL", "https://web.example.test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 401 })));
    vi.stubGlobal("defineBackground", (main: () => void) => main());
    await import("../entrypoints/background");
  });

  it("sends uninstalls to the goodbye page without technical metadata", () => {
    expect(fake.setUninstallURL).toHaveBeenLastCalledWith(
      "https://web.example.test/extension/uninstalled",
    );
  });
});
