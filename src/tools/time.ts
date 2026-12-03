/**
 * NiftyPM Time Tracking Tools
 * MCP tools for time tracking through NiftyPM API v3 (/api/v3/time-entries).
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import { assertNoOffset, assertValidV3Limit } from "../v3-helpers.js";

const idSchema = z.string().regex(/^[a-zA-Z0-9_!-]+$/);

interface TimeEntryRecord {
  id?: string;
  start?: string | null;
  end?: string | null;
  duration?: number | null;
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function normalizeTimeBound(value: string, bound: "start" | "end"): string {
  if (DATE_ONLY_PATTERN.test(value)) {
    return bound === "start" ? `${value}T00:00:00.000Z` : `${value}T23:59:59.999Z`;
  }
  return value;
}

function mapTimeReportQuery(params: Record<string, any>): Record<string, any> {
  assertNoOffset(params.offset);
  assertValidV3Limit(params.limit);

  const query: Record<string, any> = {};
  if (params.project_id !== undefined) query["projectId[eq]"] = params.project_id;
  if (params.task_id !== undefined) query["taskId[eq]"] = params.task_id;
  const memberId = params.member_id ?? params.user_id;
  if (memberId !== undefined) query["memberId[eq]"] = memberId;
  const startFrom = params.start_date ?? params.start ?? params.from;
  if (startFrom !== undefined) query["start[gte]"] = normalizeTimeBound(startFrom, "start");
  const startTo = params.end_date ?? params.end ?? params.to;
  if (startTo !== undefined) query["start[lte]"] = normalizeTimeBound(startTo, "end");
  if (params.limit !== undefined) query.limit = params.limit;
  if (params.cursor !== undefined) query.cursor = params.cursor;
  return query;
}

function mapTimeDurationQuery(params: Record<string, any>): Record<string, any> {
  const query: Record<string, any> = {
    "start[gte]": normalizeTimeBound(params.start, "start"),
    "start[lte]": normalizeTimeBound(params.end, "end"),
  };
  if (params.project_id !== undefined) query["projectId[eq]"] = params.project_id;
  if (params.task_id !== undefined) query["taskId[eq]"] = params.task_id;
  const memberId = params.member_id ?? params.user_id;
  if (memberId !== undefined) query["memberId[eq]"] = memberId;
  return query;
}

/**
 * Sum durations across v3 time entries.
 * Uses numeric `duration` (seconds) when present, otherwise computes `end - start`
 * from ISO 8601 timestamps. Running timers (`end: null`) are counted separately.
 */
function sumTimeEntryDurations(entries: readonly TimeEntryRecord[]) {
  let totalMs = 0;
  let runningEntries = 0;

  for (const entry of entries) {
    if (typeof entry.duration === "number" && Number.isFinite(entry.duration) && entry.duration >= 0) {
      totalMs += Math.round(entry.duration * 1000);
      continue;
    }

    if (entry.start && (entry.end === null || entry.end === undefined)) {
      runningEntries += 1;
      continue;
    }

    if (entry.start && entry.end) {
      const startMs = Date.parse(entry.start);
      const endMs = Date.parse(entry.end);
      if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
        totalMs += endMs - startMs;
      }
    }
  }

  const totalSeconds = totalMs / 1000;
  return {
    duration: totalSeconds,
    durationSeconds: totalSeconds,
    durationMs: totalMs,
    entryCount: entries.length,
    runningEntries,
  };
}

export function registerTimeTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // Get time report
  if (!disabledTools.includes("niftypm_get_time_report")) {
    server.addTool({
      name: "niftypm_get_time_report",
      description: "Get time tracking report",
      parameters: z.object({
        project_id: idSchema.optional().describe("Filter by project ID"),
        task_id: idSchema.optional().describe("Filter by task ID"),
        user_id: idSchema.optional().describe("Filter by user/member ID"),
        member_id: idSchema.optional().describe("Filter by team member ID (alias for user_id)"),
        start_date: z.string().optional().describe("Start date (ISO 8601 / YYYY-MM-DD)"),
        end_date: z.string().optional().describe("End date (ISO 8601 / YYYY-MM-DD)"),
        start: z.string().optional().describe("Start date alias for start_date"),
        from: z.string().optional().describe("Start date alias for start_date"),
        end: z.string().optional().describe("End date alias for end_date"),
        to: z.string().optional().describe("End date alias for end_date"),
        limit: z.number().int().min(1).max(200).optional().describe("Number of results to return (1-200)"),
        cursor: z.string().optional().describe("Pagination cursor from previous page's nextCursor"),
        offset: z.number().optional().describe("Deprecated (rejected if non-zero); use cursor instead"),
      }),
      execute: async (params: any) => {
        const query = mapTimeReportQuery(params ?? {});
        const report = await client.v3List("/time-entries", query);
        return JSON.stringify(report, null, 2);
      },
    });
  }

  // Get time duration
  if (!disabledTools.includes("niftypm_get_time_duration")) {
    server.addTool({
      name: "niftypm_get_time_duration",
      description: "Get total time duration for tasks or projects by summing matching v3 time entries",
      parameters: z.object({
        start: z.string().describe("Start date (ISO 8601 / YYYY-MM-DD) — required"),
        end: z.string().describe("End date (ISO 8601 / YYYY-MM-DD) — required"),
        project_id: idSchema.optional().describe("Filter by project ID"),
        task_id: idSchema.optional().describe("Filter by task ID"),
        member_id: idSchema.optional().describe("Filter by team member ID"),
        user_id: idSchema.optional().describe("Filter by user/member ID (alias for member_id)"),
      }),
      execute: async (params: any) => {
        const query = mapTimeDurationQuery(params);
        const entries = await client.v3ListAll<TimeEntryRecord>("/time-entries", query);
        return JSON.stringify(sumTimeEntryDurations(entries), null, 2);
      },
    });
  }
}
