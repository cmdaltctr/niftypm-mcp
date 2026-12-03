/**
 * Shared helpers for NiftyPM API v3 MCP tools.
 * Enforces cursor pagination, unsupported legacy parameter errors,
 * fractional order calculation, and per-item multi-call reporting with 429 stop.
 */

import { isRateLimitError } from "./client.js";

export const LEGACY_V1_NOTICE =
  "Uses the legacy v1.0 API, which stops on 1 September 2027.";

/**
 * Reject non-zero offset on v3 list tools, directing callers to cursor pagination.
 */
export function assertNoOffset(offset?: number): void {
  if (offset !== undefined && offset !== 0) {
    throw new Error(
      `The 'offset' parameter is no longer supported on NiftyPM API v3. Use 'cursor' (from the previous page's nextCursor) instead.`,
    );
  }
}

/**
 * Validate v3 page limit (1..200).
 */
export function assertValidV3Limit(limit?: number): void {
  if (limit !== undefined && (!Number.isInteger(limit) || limit < 1 || limit > 200)) {
    throw new Error(
      `Invalid 'limit' value (${limit}). NiftyPM API v3 accepts an integer between 1 and 200.`,
    );
  }
}

/**
 * Reject any legacy input parameter that has no v3 counterpart.
 * Throws before sending a network request, naming every supplied unsupported key.
 */
export function assertSupportedInputs(
  params: Record<string, unknown>,
  unsupported: readonly string[],
  toolName: string,
): void {
  const present = unsupported.filter((key) => params[key] !== undefined);
  if (present.length > 0) {
    throw new Error(
      `${toolName}: parameter(s) ${present.map((k) => `'${k}'`).join(", ")} are not supported by NiftyPM API v3.`,
    );
  }
}

export interface MultiCallSuccess<TItem, TResult> {
  item: TItem;
  result: TResult;
}

export interface MultiCallFailure<TItem> {
  item: TItem;
  error: string;
}

export interface MultiCallReport<TItem, TResult> {
  succeeded: Array<MultiCallSuccess<TItem, TResult>>;
  failed: Array<MultiCallFailure<TItem>>;
  rateLimited: boolean;
}

/**
 * Execute one v3 request per item sequentially, reporting every item's outcome.
 * Stops immediately on the first 429 rate-limit response and records the remaining
 * items as failed with the rate-limit error message.
 */
export async function runMultiCall<TItem, TResult>(
  items: readonly TItem[],
  fn: (item: TItem) => Promise<TResult>,
): Promise<MultiCallReport<TItem, TResult>> {
  const succeeded: Array<MultiCallSuccess<TItem, TResult>> = [];
  const failed: Array<MultiCallFailure<TItem>> = [];
  let rateLimited = false;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    try {
      const result = await fn(item);
      succeeded.push({ item, result });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      failed.push({ item, error: message });
      if (isRateLimitError(err)) {
        rateLimited = true;
        for (let j = i + 1; j < items.length; j++) {
          failed.push({ item: items[j], error: message });
        }
        break;
      }
    }
  }

  return { succeeded, failed, rateLimited };
}
