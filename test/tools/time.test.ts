/**
 * Tool registration tests for Time Tracking (NiftyPM API v3)
 * Verifies tool names, v3 /time-entries filter mapping, cursor pagination,
 * and server-side duration summation in niftypm_get_time_duration.
 */

import { describe, it, expect, beforeEach } from "vitest";
import { registerTimeTools } from "../../src/tools/time.js";
import { createMockServer, createMockClient } from "../helpers.js";

describe("registerTimeTools", () => {
  let server: ReturnType<typeof createMockServer>;
  let client: ReturnType<typeof createMockClient>;

  beforeEach(() => {
    server = createMockServer();
    client = createMockClient();
    registerTimeTools(
      server as Parameters<typeof registerTimeTools>[0],
      client as unknown as Parameters<typeof registerTimeTools>[1],
    );
  });

  it("should register 2 time tools", () => {
    expect(server.addTool).toHaveBeenCalledTimes(2);
  });

  it("should register tools with correct names", () => {
    const names = server.getToolNames();
    expect(names).toEqual(["niftypm_get_time_report", "niftypm_get_time_duration"]);
  });

  describe("niftypm_get_time_report", () => {
    it("should call v3List /time-entries with mapped bracket filters", async () => {
      const page = {
        data: [{ id: "te-1", start: "2026-01-01T09:00:00.000Z", end: "2026-01-01T10:00:00.000Z" }],
        hasMore: false,
        nextCursor: null,
      };
      client.v3List.mockResolvedValueOnce(page);
      const tool = server.getTool("niftypm_get_time_report")!;

      const raw = await tool.execute({
        project_id: "proj-1",
        task_id: "task-1",
        user_id: "mem-1",
        start_date: "2026-01-01",
        end_date: "2026-12-31",
        limit: 100,
        cursor: "cur-1",
      });

      expect(client.v3List).toHaveBeenCalledWith("/time-entries", {
        "projectId[eq]": "proj-1",
        "taskId[eq]": "task-1",
        "memberId[eq]": "mem-1",
        "start[gte]": "2026-01-01T00:00:00.000Z",
        "start[lte]": "2026-12-31T23:59:59.999Z",
        limit: 100,
        cursor: "cur-1",
      });
      expect(client.get).not.toHaveBeenCalled();
      expect(JSON.parse(raw)).toEqual(page);
    });

    it("should map member_id, start/from, and end/to aliases", async () => {
      const tool = server.getTool("niftypm_get_time_report")!;

      await tool.execute({
        member_id: "mem-2",
        from: "2026-02-01T00:00:00.000Z",
        to: "2026-02-28T23:59:59.000Z",
      });

      expect(client.v3List).toHaveBeenCalledWith("/time-entries", {
        "memberId[eq]": "mem-2",
        "start[gte]": "2026-02-01T00:00:00.000Z",
        "start[lte]": "2026-02-28T23:59:59.000Z",
      });
    });

    it("should reject non-zero offset naming cursor", async () => {
      const tool = server.getTool("niftypm_get_time_report")!;

      await expect(tool.execute({ project_id: "proj-1", offset: 25 })).rejects.toThrow(/cursor/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });

    it("should reject limit above 200", async () => {
      const tool = server.getTool("niftypm_get_time_report")!;

      await expect(tool.execute({ limit: 201 })).rejects.toThrow(/limit/i);
      expect(client.v3List).not.toHaveBeenCalled();
    });
  });

  describe("niftypm_get_time_duration", () => {
    it("should require start and end in parameter schema", () => {
      const tool = server.getTool("niftypm_get_time_duration")!;

      expect(tool.parameters.safeParse({ project_id: "proj-1" }).success).toBe(false);
      expect(tool.parameters.safeParse({ start: "2026-01-01", end: "2026-01-31" }).success).toBe(
        true,
      );
    });

    it("should call v3ListAll /time-entries and sum durations from end - start timestamps", async () => {
      client.v3ListAll.mockResolvedValueOnce([
        {
          id: "te-1",
          start: "2026-01-10T09:00:00.000Z",
          end: "2026-01-10T10:30:00.000Z",
        },
        {
          id: "te-2",
          start: "2026-01-11T14:00:00.000Z",
          end: "2026-01-11T14:45:00.000Z",
        },
        {
          id: "te-3",
          start: "2026-01-12T08:00:00.000Z",
          end: null,
        },
      ]);
      const tool = server.getTool("niftypm_get_time_duration")!;

      const raw = await tool.execute({
        start: "2026-01-01",
        end: "2026-01-31",
        project_id: "proj-1",
        task_id: "task-1",
      });

      expect(client.v3ListAll).toHaveBeenCalledWith("/time-entries", {
        "start[gte]": "2026-01-01T00:00:00.000Z",
        "start[lte]": "2026-01-31T23:59:59.999Z",
        "projectId[eq]": "proj-1",
        "taskId[eq]": "task-1",
      });
      expect(client.get).not.toHaveBeenCalled();

      // 1.5h (5400s) + 45m (2700s) = 8100s; 1 running entry ignored
      expect(JSON.parse(raw)).toEqual({
        duration: 8100,
        durationSeconds: 8100,
        durationMs: 8100000,
        entryCount: 3,
        runningEntries: 1,
      });
    });

    it("should handle entries with numeric duration field alongside start/end entries", async () => {
      client.v3ListAll.mockResolvedValueOnce([
        { id: "te-1", duration: 1800 },
        {
          id: "te-2",
          start: "2026-01-15T10:00:00.000Z",
          end: "2026-01-15T11:00:00.000Z",
        },
      ]);
      const tool = server.getTool("niftypm_get_time_duration")!;

      const raw = await tool.execute({
        start: "2026-01-01",
        end: "2026-01-31",
        member_id: "mem-1",
      });

      expect(client.v3ListAll).toHaveBeenCalledWith("/time-entries", {
        "start[gte]": "2026-01-01T00:00:00.000Z",
        "start[lte]": "2026-01-31T23:59:59.999Z",
        "memberId[eq]": "mem-1",
      });
      expect(JSON.parse(raw)).toEqual({
        duration: 5400,
        durationSeconds: 5400,
        durationMs: 5400000,
        entryCount: 2,
        runningEntries: 0,
      });
    });

    it("should return zero duration when no time entries match", async () => {
      client.v3ListAll.mockResolvedValueOnce([]);
      const tool = server.getTool("niftypm_get_time_duration")!;

      const raw = await tool.execute({
        start: "2026-01-01",
        end: "2026-01-31",
      });

      expect(JSON.parse(raw)).toEqual({
        duration: 0,
        durationSeconds: 0,
        durationMs: 0,
        entryCount: 0,
        runningEntries: 0,
      });
    });

    it("should pass full ISO timestamps through untouched", async () => {
      client.v3ListAll.mockResolvedValueOnce([]);
      const tool = server.getTool("niftypm_get_time_duration")!;

      await tool.execute({
        start: "2026-02-01T08:30:00.000Z",
        end: "2026-02-01T17:15:00.000Z",
      });

      expect(client.v3ListAll).toHaveBeenCalledWith("/time-entries", {
        "start[gte]": "2026-02-01T08:30:00.000Z",
        "start[lte]": "2026-02-01T17:15:00.000Z",
      });
    });
  });
});
