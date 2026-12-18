import {
  getAccessFallbackHTTPStatus,
  isHTTPAccessFallbackError,
} from "next/dist/client/components/http-access-fallback/http-access-fallback";
import { getURLFromRedirectError } from "next/dist/client/components/redirect";
import { isRedirectError } from "next/dist/client/components/redirect-error";

/**
 * What redirect(), notFound() and the like threw, or null for a real error. Next has no public way
 * to read these (unstable_rethrow only throws them again), so this is the one place that uses its
 * internals; respond.test.ts throws the real ones.
 */
export function nextSignal(error: unknown): { redirect: string } | { status: number } | null {
  if (isRedirectError(error)) return { redirect: getURLFromRedirectError(error) };
  if (isHTTPAccessFallbackError(error)) return { status: getAccessFallbackHTTPStatus(error) };
  return null;
}
