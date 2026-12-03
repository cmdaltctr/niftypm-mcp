/**
 * Unit tests for NiftyPMClient v3 request layer (Decisions 1, 6, 7).
 * Covers path building, PATCH, list envelopes & cursor loops, RFC 7807 errors,
 * Idempotency-Key retries, 429 Retry-After / retryAfter handling, and PATCH mutations.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NiftyPMClient, type MutationEntry } from "../src/client.js";
import type { NiftyPMConfig } from "../src/config.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createConfig(overrides: Partial<NiftyPMConfig> = {}): NiftyPMConfig {
  return {
    apiToken: "nft_user_secret_token_12345",
    clientId: "",
    clientSecret: "",
    accessToken: "",
    refreshToken: "",
    baseUrl: "https://openapi.niftypm.com",
    enabledTools: {} as NiftyPMConfig["enabledTools"],
    disabledTools: [],
    ...overrides,
  };
}

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

describe("NiftyPMClient v3 request layer", () => {
  let client: NiftyPMClient;

  beforeEach(() => {
    client = new NiftyPMClient(createConfig());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ── Task 2.1: path building, PATCH, envelopes, cursor loop ──────────

  describe("v3 path building and HTTP methods", () => {
    it("v3Get builds /api/v3 path and appends defined query params", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(jsonResponse({ id: "t1", name: "Task" }));

      const res = await client.v3Get<{ id: string }>("/tasks/t1", {
        expand: "customFields",
        unused: undefined,
        empty: null,
      });

      expect(res).toEqual({ id: "t1", name: "Task" });
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [url, init] = fetchSpy.mock.calls[0];
      expect(url).toBe("https://openapi.niftypm.com/api/v3/tasks/t1?expand=customFields");
      expect(init?.method).toBe("GET");
      expect((init?.headers as Headers).get("Authorization")).toBe(
        "Bearer nft_user_secret_token_12345",
      );
    });

    it("v3Get serializes array query params as comma-separated lists and skips nullish/empty arrays", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(jsonResponse({ data: [], hasMore: false, nextCursor: null }));

      await client.v3Get("/tasks", {
        expand: ["labels", null, "assignees", undefined],
        empty: [],
        allNullish: [null, undefined],
        projectId: "p1",
      });

      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const url = new URL(String(fetchSpy.mock.calls[0][0]));
      expect(url.searchParams.getAll("expand")).toEqual(["labels,assignees"]);
      expect(url.searchParams.has("empty")).toBe(false);
      expect(url.searchParams.has("allNullish")).toBe(false);
      expect(url.searchParams.get("projectId")).toBe("p1");
    });

    it("v3Patch sends PATCH with JSON body to /api/v3", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(jsonResponse({ id: "t1", name: "Updated" }));

      const res = await client.v3Patch("/tasks/t1", { name: "Updated" });

      expect(res).toEqual({ id: "t1", name: "Updated" });
      const [url, init] = fetchSpy.mock.calls[0];
      expect(url).toBe("https://openapi.niftypm.com/api/v3/tasks/t1");
      expect(init?.method).toBe("PATCH");
      expect(init?.body).toBe(JSON.stringify({ name: "Updated" }));
    });

    it("v3Delete sends DELETE to /api/v3", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response(null, { status: 204 }));

      await client.v3Delete("/tasks/t1");

      const [url, init] = fetchSpy.mock.calls[0];
      expect(url).toBe("https://openapi.niftypm.com/api/v3/tasks/t1");
      expect(init?.method).toBe("DELETE");
    });

    it("v3List reads one page envelope (data, hasMore, nextCursor)", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        jsonResponse({
          data: [{ id: "t1" }, { id: "t2" }],
          total: 5,
          limit: 2,
          hasMore: true,
          nextCursor: "cur_2",
        }),
      );

      const page = await client.v3List<{ id: string }>("/tasks", {
        projectId: "p1",
        limit: 2,
      });

      expect(fetchSpy.mock.calls[0][0]).toBe(
        "https://openapi.niftypm.com/api/v3/tasks?projectId=p1&limit=2",
      );
      expect(page).toMatchObject({
        data: [{ id: "t1" }, { id: "t2" }],
        hasMore: true,
        nextCursor: "cur_2",
      });
    });

    it("v3ListAll follows nextCursor until hasMore is false", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          jsonResponse({
            data: [{ id: "t1" }, { id: "t2" }],
            hasMore: true,
            nextCursor: "cur_2",
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            data: [{ id: "t3" }],
            hasMore: false,
            nextCursor: null,
          }),
        );

      const items = await client.v3ListAll<{ id: string }>("/tasks", {
        projectId: "p1",
        limit: 200,
      });

      expect(items).toEqual([{ id: "t1" }, { id: "t2" }, { id: "t3" }]);
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      expect(fetchSpy.mock.calls[0][0]).toBe(
        "https://openapi.niftypm.com/api/v3/tasks?projectId=p1&limit=200",
      );
      expect(fetchSpy.mock.calls[1][0]).toBe(
        "https://openapi.niftypm.com/api/v3/tasks?projectId=p1&limit=200&cursor=cur_2",
      );
    });

    it("v3ListAll refuses an empty page that claims hasMore is true", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        jsonResponse({
          data: [],
          hasMore: true,
          nextCursor: "cur_stuck",
        }),
      );

      await expect(client.v3ListAll("/tasks")).rejects.toThrow(/empty page/i);
    });

    it("v3ListAll refuses repeated IDs across pages", async () => {
      vi.spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(
          jsonResponse({
            data: [{ id: "t1" }, { id: "t2" }],
            hasMore: true,
            nextCursor: "cur_2",
          }),
        )
        .mockResolvedValueOnce(
          jsonResponse({
            data: [{ id: "t2" }, { id: "t3" }],
            hasMore: false,
            nextCursor: null,
          }),
        );

      await expect(client.v3ListAll("/tasks")).rejects.toThrow(/repeated|duplicate/i);
    });
  });

  // ── Task 2.2: Problem-details (RFC 7807) errors ─────────────────────

  describe("v3 RFC 7807 problem-details errors", () => {
    it("formats status, code, title, and detail truncated to 300 characters", async () => {
      const longDetail = "x".repeat(450);
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        jsonResponse(
          {
            status: 404,
            code: "resource_not_found",
            title: "Resource not found",
            detail: longDetail,
            requestId: "req_123",
          },
          { status: 404, statusText: "Not Found" },
        ),
      );

      const err = await client.v3Get("/tasks/missing").catch((e: Error) => e);
      expect(err).toBeInstanceOf(Error);
      const msg = (err as Error).message;
      expect(msg).toContain("404");
      expect(msg).toContain("resource_not_found");
      expect(msg).toContain("Resource not found");
      expect(msg).toContain("x".repeat(300));
      expect(msg).not.toContain("x".repeat(301));
      // Must not leak tokens, headers, or raw JSON body
      expect(msg).not.toContain("nft_user_secret_token_12345");
      expect(msg).not.toContain("Authorization");
      expect(msg).not.toContain("req_123");
    });

    it("includes re-read guidance on 409 stale_write", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        jsonResponse(
          {
            status: 409,
            code: "stale_write",
            title: "Stale write",
            detail: "Record was modified after expectedUpdatedAt",
          },
          { status: 409, statusText: "Conflict" },
        ),
      );

      const err = await client
        .v3Patch("/tasks/t1", { name: "x", expectedUpdatedAt: "2026-01-01T00:00:00Z" })
        .catch((e: Error) => e);
      const msg = (err as Error).message;
      expect(msg).toContain("409");
      expect(msg).toContain("stale_write");
      expect(msg).toMatch(/read .* again/i);
    });

    it("falls back to status and statusText when error body is not valid JSON", async () => {
      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response("<html>502 Bad Gateway - secret leak</html>", {
          status: 502,
          statusText: "Bad Gateway",
          headers: { "Content-Type": "text/html" },
        }),
      );

      const err = await client.v3Get("/tasks/t1").catch((e: Error) => e);
      const msg = (err as Error).message;
      expect(msg).toBe("NiftyPM API error (502): Bad Gateway");
      expect(msg).not.toContain("secret leak");
    });
  });

  // ── Task 2.3: Idempotency-Key on v3 POST ────────────────────────────

  describe("v3 POST Idempotency-Key", () => {
    it("sends a random UUID Idempotency-Key on every v3Post and uses different keys across calls", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async () => jsonResponse({ id: "t1" }, { status: 201 }));

      await client.v3Post("/tasks", { name: "A" });
      await client.v3Post("/tasks", { name: "B" });

      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const key1 = (fetchSpy.mock.calls[0][1]?.headers as Headers).get("Idempotency-Key");
      const key2 = (fetchSpy.mock.calls[1][1]?.headers as Headers).get("Idempotency-Key");
      expect(key1).toMatch(UUID_RE);
      expect(key2).toMatch(UUID_RE);
      expect(key1).not.toBe(key2);
    });

    it("retries once with the same Idempotency-Key on network failure", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockRejectedValueOnce(new TypeError("fetch failed"))
        .mockResolvedValueOnce(jsonResponse({ id: "t1" }, { status: 201 }));

      const res = await client.v3Post("/tasks", { name: "Retry me" });

      expect(res).toEqual({ id: "t1" });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const key1 = (fetchSpy.mock.calls[0][1]?.headers as Headers).get("Idempotency-Key");
      const key2 = (fetchSpy.mock.calls[1][1]?.headers as Headers).get("Idempotency-Key");
      expect(key1).toMatch(UUID_RE);
      expect(key2).toBe(key1);
    });

    it("retries once with the same Idempotency-Key on 502 response", async () => {
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502, statusText: "Bad Gateway" }))
        .mockResolvedValueOnce(jsonResponse({ id: "t1" }, { status: 201 }));

      const res = await client.v3Post("/tasks", { name: "Retry 502" });

      expect(res).toEqual({ id: "t1" });
      expect(fetchSpy).toHaveBeenCalledTimes(2);
      const key1 = (fetchSpy.mock.calls[0][1]?.headers as Headers).get("Idempotency-Key");
      const key2 = (fetchSpy.mock.calls[1][1]?.headers as Headers).get("Idempotency-Key");
      expect(key1).toMatch(UUID_RE);
      expect(key2).toBe(key1);
    });
  });

  // ── Task 2.4: 429 rate-limit reporting without retry ────────────────

  describe("v3 429 rate-limit handling", () => {
    it("reports wait from Retry-After header and does not retry", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        jsonResponse(
          { status: 429, code: "rate_limited", title: "Too Many Requests" },
          { status: 429, statusText: "Too Many Requests", headers: { "Retry-After": "600" } },
        ),
      );

      const err = await client.v3Post("/tasks", { name: "Blocked" }).catch((e: Error) => e);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const msg = (err as Error).message;
      expect(msg).toContain("429");
      expect(msg).toContain("600");
    });

    it("reports wait from body retryAfter when Retry-After header is absent and does not retry", async () => {
      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        jsonResponse(
          {
            status: 429,
            code: "rate_limited",
            title: "Too Many Requests",
            retryAfter: 900,
          },
          { status: 429, statusText: "Too Many Requests" },
        ),
      );

      const err = await client.v3Get("/tasks").catch((e: Error) => e);
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const msg = (err as Error).message;
      expect(msg).toContain("429");
      expect(msg).toContain("900");
    });
  });

  // ── Task 2.5: PATCH triggers onMutation ─────────────────────────────

  describe("v3 PATCH mutation callback", () => {
    it("invokes onMutation after a successful v3 PATCH", async () => {
      const mutations: MutationEntry[] = [];
      client.onMutation = (entry) => {
        mutations.push(entry);
      };

      vi.spyOn(globalThis, "fetch").mockResolvedValue(
        jsonResponse({ id: "t1", name: "Renamed", projectId: "p1" }),
      );

      await client.v3Patch("/tasks/t1", { name: "Renamed" });

      expect(mutations).toHaveLength(1);
      expect(mutations[0]).toMatchObject({
        method: "PATCH",
        endpoint: "/api/v3/tasks/t1",
        requestBody: { name: "Renamed" },
        responseBody: { id: "t1", name: "Renamed", projectId: "p1" },
      });
    });
  });
});
