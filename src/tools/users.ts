/**
 * NiftyPM Users Tools
 * MCP tools for reading the authenticated team member profile via NiftyPM API v3
 * (/api/v3/members/me).
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";

export function registerUsersTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // Get current user (returns the authenticated team member record on v3)
  if (!disabledTools.includes("niftypm_get_current_user")) {
    server.addTool({
      name: "niftypm_get_current_user",
      description: "Get the currently authenticated team member profile",
      parameters: z.object({}),
      execute: async () => {
        const member = await client.v3Get("/members/me");
        return JSON.stringify(member, null, 2);
      },
    });
  }
}
