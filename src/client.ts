/**
 * NiftyPM API Client
 * Handles authentication and HTTP requests to the NiftyPM API.
 * Automatically refreshes the access token on 401 responses
 * using the stored refresh token (in-memory only — does not
 * persist the new token to disk or env).
 */

import type { NiftyPMConfig } from "./config.js";

export interface MutationEntry {
  method: string;
  endpoint: string;
  baseUrl?: string;
  requestBody?: any;
  responseBody?: any;
}

export interface V3ListPage<T> {
  data: T[];
  hasMore: boolean;
  nextCursor: string | null;
  total?: number;
  limit?: number;
}

export class NiftyPMV3Error extends Error {
  readonly status: number;
  readonly code?: string;
  readonly retryAfter?: string | number;

  constructor(
    message: string,
    status: number,
    code?: string,
    retryAfter?: string | number,
  ) {
    super(message);
    this.name = "NiftyPMV3Error";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export function isRateLimitError(err: unknown): boolean {
  if (err instanceof NiftyPMV3Error) return err.status === 429;
  return err instanceof Error && /\(429\)/.test(err.message);
}

const V3_TRANSIENT_STATUSES = new Set([500, 502, 503, 504]);
const MAX_V3_DETAIL_LENGTH = 300;
const DEFAULT_V3_MAX_PAGES = 200;

function formatRetryWait(retryAfter: string | number | null | undefined): string {
  if (retryAfter === undefined || retryAfter === null) {
    return "wait time unknown, wait at least 10 minutes";
  }
  const text = String(retryAfter).trim();
  if (!text) {
    return "wait time unknown, wait at least 10 minutes";
  }
  return /^\d+$/.test(text) ? `retry after ${text} seconds` : `retry after ${text}`;
}

function appendQueryParams(url: URL, params?: Record<string, any>): void {
  if (!params) return;
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null) {
          url.searchParams.append(key, String(item));
        }
      }
    } else {
      url.searchParams.append(key, String(value));
    }
  }
}

/**
 * Build the error message for a non-OK response. Uses statusText only, to
 * avoid leaking upstream error bodies into logs or LLM context. A 429 adds
 * the Retry-After wait, because NiftyPM blocks for 10 to 60 minutes and
 * retrying sooner does not shorten the block.
 */
function apiErrorMessage(response: Response): string {
  const base = `NiftyPM API error (${response.status}): ${response.statusText}`;
  if (response.status !== 429) return base;

  const retryAfter = response.headers.get("Retry-After");
  const wait = retryAfter
    ? /^\d+$/.test(retryAfter.trim())
      ? `retry after ${retryAfter.trim()} seconds`
      : `retry after ${retryAfter}`
    : "wait time unknown, wait at least 10 minutes";
  return `${base}. Rate limited; ${wait} (NiftyPM blocks for 10 to 60 minutes; retrying sooner does not help).`;
}

export class NiftyPMClient {
  private config: NiftyPMConfig;

  /** Prevent concurrent refresh attempts. */
  private refreshPromise: Promise<void> | null = null;

  /** Optional callback fired after successful POST/PUT/PATCH/DELETE. */
  onMutation?: (entry: MutationEntry) => void | Promise<void>;

  constructor(config: NiftyPMConfig) {
    this.config = config;
  }

  /**
   * Whether the client is using the personal access token (primary
   * mode) rather than the OAuth access token (fallback mode).
   */
  private get isApiTokenMode(): boolean {
    return !!this.config.apiToken;
  }

  /**
   * The Bearer credential to send on authenticated requests.
   * Prefers the personal access token (primary) and falls back to
   * the OAuth access token when no API token is configured.
   */
  private activeToken(): string {
    return this.config.apiToken || this.config.accessToken;
  }

  /**
   * Generate Basic authentication header for token endpoints
   */
  getBasicAuthHeader(): string {
    return `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64")}`;
  }

  /**
   * Refresh the access token using the stored refresh token.
   * Mutates this.config.accessToken on success.
   * Returns early if no refresh token is configured.
   */
  async refreshAccessToken(): Promise<void> {
    if (!this.config.refreshToken) {
      return;
    }

    // If a refresh is already in-flight, wait for it instead of
    // firing a duplicate request.
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = this._doRefresh();
    try {
      await this.refreshPromise;
    } finally {
      this.refreshPromise = null;
    }
  }

  private async _doRefresh(): Promise<void> {
    const response = await fetch(`${this.config.baseUrl}/oauth/token`, {
      method: "POST",
      headers: {
        Authorization: this.getBasicAuthHeader(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        grant_type: "refresh_token",
        refresh_token: this.config.refreshToken,
      }),
    });

    if (!response.ok) {
      let errorMessage = response.statusText;
      try {
        const err = (await response.json()) as any;
        errorMessage = err.message || err.error || response.statusText;
      } catch {
        /* fall back to statusText */
      }
      throw new Error(`Token refresh failed (${response.status}): ${errorMessage}`);
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
    };

    // Mutate the in-memory config so subsequent requests use the new token.
    this.config.accessToken = data.access_token;
    if (data.refresh_token) {
      this.config.refreshToken = data.refresh_token;
    }
  }

  /**
   * Make an authenticated request to the NiftyPM API.
   * Automatically refreshes the access token on 401 and retries
   * the request once, provided the request used the default Bearer
   * token (not a caller-supplied Authorization header).
   */
  async request<T>(endpoint: string, options: RequestInit = {}, baseUrl?: string): Promise<T> {
    const url = `${baseUrl || this.config.baseUrl}${endpoint}`;

    const headers = new Headers(options.headers);
    const hasCustomAuth = headers.has("Authorization");
    if (!hasCustomAuth) {
      headers.set("Authorization", `Bearer ${this.activeToken()}`);
    }
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    // Reuse the same request init across retry attempts.
    const requestInit: RequestInit = { ...options, headers };

    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(url, requestInit);

      // On first 401 with default Bearer auth, recover — but only in
      // OAuth mode, where a refresh-token exchange can produce a fresh
      // access token. In API-token mode there is no refresh mechanism,
      // so surface an actionable error instead.
      if (response.status === 401 && !hasCustomAuth && attempt === 0) {
        if (this.isApiTokenMode) {
          throw new Error(
            `NiftyPM API error (401): NIFTYPM_API_TOKEN was rejected. ` +
              `Rotate or revoke it from NiftyPM Settings → MCP & AI assistants → ` +
              `API tokens, then update NIFTYPM_API_TOKEN.`,
          );
        }
        await this.refreshAccessToken();
        headers.set("Authorization", `Bearer ${this.activeToken()}`);
        continue; // retry with fresh token
      }

      if (!response.ok) {
        // Use statusText only to avoid leaking upstream error bodies
        // (which could contain tokens) into logs or LLM context.
        throw new Error(apiErrorMessage(response));
      }

      // 204 No Content — no body to parse
      if (response.status === 204) {
        this.fireMutation(options.method, endpoint, baseUrl, options.body);
        return {} as T;
      }

      const result = (await response.json()) as T;
      this.fireMutation(options.method, endpoint, baseUrl, options.body, result);
      return result;
    }

    // Should never be reached — the loop always returns or throws.
    throw new Error("NiftyPM API error: unexpected request state");
  }

  /**
   * Fire onMutation callback for POST/PUT/PATCH/DELETE if set.
   * Errors are caught and logged to stderr — never propagate.
   */
  private fireMutation(
    method: string | undefined,
    endpoint: string,
    baseUrl?: string,
    requestBody?: BodyInit | null,
    responseBody?: any,
  ): void {
    if (!this.onMutation) return;
    const upper = (method || "GET").toUpperCase();
    if (!["POST", "PUT", "PATCH", "DELETE"].includes(upper)) return;

    let parsedBody: any = undefined;
    if (requestBody && typeof requestBody === "string") {
      try {
        parsedBody = JSON.parse(requestBody);
      } catch {
        /* not JSON */
      }
    }

    try {
      const pending = this.onMutation({
        method: upper,
        endpoint,
        baseUrl,
        requestBody: parsedBody,
        responseBody,
      });
      void Promise.resolve(pending).catch(() => {
        console.error("[local-sync] Mutation callback failed; cloud result is unchanged.");
      });
    } catch {
      console.error("[local-sync] Mutation callback failed; cloud result is unchanged.");
    }
  }

  /**
   * POST multipart form data to the NiftyPM API.
   *
   * Do not set Content-Type here: fetch/FormData must generate the
   * multipart boundary for both Node 18+ and Cloudflare Workers runtimes.
   */
  async formUpload<T>(
    endpoint: string,
    formData: FormData,
    params?: Record<string, any>,
  ): Promise<T> {
    const url = new URL(`${this.config.baseUrl}${endpoint}`);
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          url.searchParams.append(key, String(value));
        }
      });
    }

    const headers = new Headers({
      Authorization: `Bearer ${this.activeToken()}`,
    });

    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await fetch(url.toString(), {
        method: "POST",
        headers,
        body: formData,
      });

      if (response.status === 401 && attempt === 0) {
        if (this.isApiTokenMode) {
          throw new Error(
            `NiftyPM API error (401): NIFTYPM_API_TOKEN was rejected. ` +
              `Rotate or revoke it from NiftyPM Settings → MCP & AI assistants → ` +
              `API tokens, then update NIFTYPM_API_TOKEN.`,
          );
        }
        await this.refreshAccessToken();
        headers.set("Authorization", `Bearer ${this.activeToken()}`);
        continue;
      }

      if (!response.ok) {
        throw new Error(apiErrorMessage(response));
      }

      const result = (await response.json()) as T;
      this.fireMutation("POST", endpoint, undefined, undefined, result);
      return result;
    }

    throw new Error("NiftyPM API error: unexpected upload request state");
  }

  /**
   * GET request
   */
  async get<T>(endpoint: string, params?: Record<string, any>): Promise<T> {
    const url = new URL(`${this.config.baseUrl}${endpoint}`);
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          url.searchParams.append(key, String(value));
        }
      });
    }

    return this.request<T>(url.pathname + url.search, { method: "GET" });
  }

  /**
   * POST request
   */
  async post<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: "POST",
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  /**
   * PUT request
   */
  async put<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(endpoint, {
      method: "PUT",
      body: body ? JSON.stringify(body) : undefined,
    });
  }

  /**
   * DELETE request
   */
  async delete<T>(endpoint: string, options?: { body?: any }): Promise<T> {
    return this.request<T>(endpoint, {
      method: "DELETE",
      body: options?.body ? JSON.stringify(options.body) : undefined,
    });
  }

  // ── Internal API (api.niftypm.com) ─────────────────────────────────
  // Checklist endpoints live on a different base URL than the public
  // OpenAPI spec. These methods mirror get/post/put/delete but target
  // config.internalBaseUrl. Write operations require the teamToken
  // (from the web app's nifty_auth cookie), not the OAuth access_token.
  // See docs/api/checklist-api-discovery.md.

  private internalAuthHeaders(): HeadersInit {
    // Use teamToken if available; fall back to the active token
    // (apiToken primary, accessToken fallback) for reads.
    const token = this.config.teamToken || this.activeToken();
    return { Authorization: `Bearer ${token}` };
  }

  async internalGet<T>(endpoint: string, params?: Record<string, any>): Promise<T> {
    const url = new URL(`${this.config.internalBaseUrl}${endpoint}`);
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          url.searchParams.append(key, String(value));
        }
      });
    }
    return this.request<T>(
      url.pathname + url.search,
      {
        method: "GET",
        headers: this.internalAuthHeaders(),
      },
      this.config.internalBaseUrl,
    );
  }

  async internalPost<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(
      endpoint,
      {
        method: "POST",
        headers: this.internalAuthHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      },
      this.config.internalBaseUrl,
    );
  }

  async internalPut<T>(endpoint: string, body?: any): Promise<T> {
    return this.request<T>(
      endpoint,
      {
        method: "PUT",
        headers: this.internalAuthHeaders(),
        body: body ? JSON.stringify(body) : undefined,
      },
      this.config.internalBaseUrl,
    );
  }

  async internalDelete<T>(endpoint: string): Promise<T> {
    return this.request<T>(
      endpoint,
      {
        method: "DELETE",
        headers: this.internalAuthHeaders(),
      },
      this.config.internalBaseUrl,
    );
  }

  // ── Public API v3 (/api/v3) ────────────────────────────────────────

  private normalizeV3Path(path: string): string {
    if (path === "/api/v3" || path.startsWith("/api/v3/") || path.startsWith("/api/v3?")) {
      return path;
    }
    const clean = path.startsWith("/") ? path : `/${path}`;
    return `/api/v3${clean}`;
  }

  private async buildV3Error(response: Response): Promise<NiftyPMV3Error> {
    let parsed: Record<string, unknown> | null = null;
    try {
      const json = await response.json();
      if (json && typeof json === "object" && !Array.isArray(json)) {
        const obj = json as Record<string, unknown>;
        const hasProblemField =
          typeof obj.code === "string" ||
          typeof obj.title === "string" ||
          typeof obj.detail === "string" ||
          obj.retryAfter !== undefined;
        if (hasProblemField) {
          parsed = obj;
        }
      }
    } catch {
      /* non-JSON error body: fall back to statusText only */
    }

    if (!parsed) {
      return new NiftyPMV3Error(apiErrorMessage(response), response.status);
    }

    const code = typeof parsed.code === "string" ? parsed.code : undefined;
    const title = typeof parsed.title === "string" ? parsed.title : response.statusText;
    const detail =
      typeof parsed.detail === "string"
        ? parsed.detail.slice(0, MAX_V3_DETAIL_LENGTH)
        : undefined;

    let message = `NiftyPM API error (${response.status})${code ? ` [${code}]` : ""}: ${title}`;
    if (detail) {
      message += ` - ${detail}`;
    }

    let retryAfter: string | number | undefined;
    if (response.status === 429) {
      const headerRetry = response.headers.get("Retry-After");
      const bodyRetry =
        typeof parsed.retryAfter === "number" || typeof parsed.retryAfter === "string"
          ? parsed.retryAfter
          : undefined;
      retryAfter = headerRetry ?? bodyRetry;
      const wait = formatRetryWait(retryAfter);
      message += `. Rate limited; ${wait} (NiftyPM blocks for 10 to 60 minutes; retrying sooner does not help).`;
    } else if (response.status === 409 && code === "stale_write") {
      message += ". Read the record again and repeat the change.";
    }

    return new NiftyPMV3Error(message, response.status, code, retryAfter);
  }

  private async v3Request<T>(
    path: string,
    options: RequestInit = {},
    retryOnTransient = false,
  ): Promise<T> {
    const endpoint = this.normalizeV3Path(path);
    const url = `${this.config.baseUrl}${endpoint}`;

    const headers = new Headers(options.headers);
    const hasCustomAuth = headers.has("Authorization");
    if (!hasCustomAuth) {
      headers.set("Authorization", `Bearer ${this.activeToken()}`);
    }
    if (!headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }

    let didRefresh = false;
    let transientRetries = 0;

    while (true) {
      let response: Response;
      try {
        response = await fetch(url, { ...options, headers });
      } catch (err) {
        if (retryOnTransient && transientRetries < 1) {
          transientRetries += 1;
          continue;
        }
        throw err;
      }

      if (response.status === 401 && !hasCustomAuth && !didRefresh) {
        if (this.isApiTokenMode) {
          throw new Error(
            `NiftyPM API error (401): NIFTYPM_API_TOKEN was rejected. ` +
              `Rotate or revoke it from NiftyPM Settings → MCP & AI assistants → ` +
              `API tokens, then update NIFTYPM_API_TOKEN.`,
          );
        }
        didRefresh = true;
        await this.refreshAccessToken();
        headers.set("Authorization", `Bearer ${this.activeToken()}`);
        continue;
      }

      if (
        retryOnTransient &&
        transientRetries < 1 &&
        V3_TRANSIENT_STATUSES.has(response.status)
      ) {
        transientRetries += 1;
        continue;
      }

      if (!response.ok) {
        throw await this.buildV3Error(response);
      }

      if (response.status === 204) {
        this.fireMutation(options.method, endpoint, undefined, options.body);
        return {} as T;
      }

      const result = (await response.json()) as T;
      this.fireMutation(options.method, endpoint, undefined, options.body, result);
      return result;
    }
  }

  /**
   * GET request to NiftyPM API v3
   */
  async v3Get<T>(path: string, params?: Record<string, any>): Promise<T> {
    const url = new URL(`${this.config.baseUrl}${this.normalizeV3Path(path)}`);
    appendQueryParams(url, params);
    return this.v3Request<T>(url.pathname + url.search, { method: "GET" });
  }

  /**
   * POST request to NiftyPM API v3 with Idempotency-Key and single transient retry
   */
  async v3Post<T>(path: string, body?: any): Promise<T> {
    const idempotencyKey = crypto.randomUUID();
    return this.v3Request<T>(
      path,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      },
      true,
    );
  }

  /**
   * PATCH request to NiftyPM API v3
   */
  async v3Patch<T>(path: string, body?: any): Promise<T> {
    return this.v3Request<T>(path, {
      method: "PATCH",
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  /**
   * DELETE request to NiftyPM API v3
   */
  async v3Delete<T>(path: string, options?: { body?: any }): Promise<T> {
    return this.v3Request<T>(path, {
      method: "DELETE",
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  }

  /**
   * Read one paginated page from NiftyPM API v3
   */
  async v3List<T>(path: string, params?: Record<string, any>): Promise<V3ListPage<T>> {
    const raw = await this.v3Get<any>(path, params);
    if (!raw || typeof raw !== "object" || Array.isArray(raw) || !Array.isArray(raw.data)) {
      throw new Error(`NiftyPM API v3 list response from ${path} did not contain a data array`);
    }
    if (["tasks", "items", "projects", "members"].some((k) => Object.hasOwn(raw, k))) {
      throw new Error(`NiftyPM API v3 list response from ${path} contained mixed legacy envelope keys`);
    }
    if (typeof raw.hasMore !== "boolean") {
      throw new Error(`NiftyPM API v3 list response from ${path} is missing a boolean hasMore flag`);
    }
    const page: V3ListPage<T> = {
      data: raw.data as T[],
      hasMore: raw.hasMore,
      nextCursor: typeof raw.nextCursor === "string" ? raw.nextCursor : null,
    };
    if (typeof raw.total === "number") page.total = raw.total;
    if (typeof raw.limit === "number") page.limit = raw.limit;
    return page;
  }

  /**
   * Follow v3 cursor pagination until hasMore is false.
   * Refuses empty pages that claim hasMore, missing/repeated cursors,
   * and repeated item IDs.
   */
  async v3ListAll<T extends { id?: string } = any>(
    path: string,
    params?: Record<string, any>,
    options?: { maxPages?: number },
  ): Promise<T[]> {
    const maxPages = options?.maxPages ?? DEFAULT_V3_MAX_PAGES;
    const all: T[] = [];
    const seenIds = new Set<string>();
    const seenCursors = new Set<string>();
    let cursor: string | undefined =
      typeof params?.cursor === "string" ? params.cursor : undefined;

    for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
      const page = await this.v3List<T>(path, { ...params, cursor });

      if (page.data.length === 0 && page.hasMore) {
        throw new Error(
          `NiftyPM API v3 pagination error on ${path}: empty page returned with hasMore=true`,
        );
      }

      for (const item of page.data) {
        if (item && typeof item === "object" && typeof item.id === "string" && item.id.length > 0) {
          if (seenIds.has(item.id)) {
            throw new Error(
              `NiftyPM API v3 pagination error on ${path}: repeated item ID "${item.id}" across pages`,
            );
          }
          seenIds.add(item.id);
        }
        all.push(item);
      }

      if (!page.hasMore) {
        return all;
      }

      if (!page.nextCursor) {
        throw new Error(
          `NiftyPM API v3 pagination error on ${path}: hasMore=true without nextCursor`,
        );
      }
      if (seenCursors.has(page.nextCursor)) {
        throw new Error(
          `NiftyPM API v3 pagination error on ${path}: repeated cursor "${page.nextCursor}"`,
        );
      }
      seenCursors.add(page.nextCursor);
      cursor = page.nextCursor;
    }

    throw new Error(
      `NiftyPM API v3 pagination error on ${path}: exceeded maximum page limit (${maxPages})`,
    );
  }
}
