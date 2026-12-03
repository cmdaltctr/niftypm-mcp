/**
 * NiftyPM Invite Tools
 * MCP tools for managing invite links in NiftyPM
 */

import { z } from "zod";
import type { NiftyPMClient } from "../client.js";
import { LEGACY_V1_NOTICE } from "../v3-helpers.js";

export function registerInviteTools(server: any, client: NiftyPMClient, disabledTools: string[] = []) {
  // List invite links
  if (!disabledTools.includes("niftypm_list_invite_links")) {
  server.addTool({
    name: "niftypm_list_invite_links",
    description: `List all active invite links. ${LEGACY_V1_NOTICE}`,
    parameters: z.object({}),
    execute: async () => {
      const invites = await client.get("/api/v1.0/invites");
      return JSON.stringify(invites, null, 2);
    },
  });
  }
}
