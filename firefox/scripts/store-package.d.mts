export const STORE_MODE_ENV: string;
export const PRODUCTION_WEB_ORIGIN: string;
export const PRODUCTION_CONVEX_ORIGIN: string;
export const PRODUCTION_CLERK_FAPI_ORIGIN: string;
export const GECKO_ADDON_ID: string;
export const MINIMUM_FIREFOX_VERSION: string;
export const DATA_COLLECTION_PERMISSIONS: Readonly<{
  required: readonly string[];
  optional: readonly string[];
}>;
export const AUDITED_PERMISSIONS: readonly string[];
export const AUDITED_HOST_PERMISSIONS: readonly string[];

export function isFirefoxVersion(value: unknown): boolean;
export function clerkFrontendApiHostFromPublishableKey(key: string): string;
export function validateStoreEnvironment(
  source: Record<string, string | undefined>,
): Readonly<Record<string, string>>;
export function validateStoreManifest(
  manifest: Record<string, unknown>,
  expectedFapiOrigin?: string,
  options?: { requireGeneratedFields?: boolean },
): true;
export function validateStoreZip(
  zipPath: string,
  expectedFapiOrigin?: string,
): Promise<Record<string, unknown>>;
