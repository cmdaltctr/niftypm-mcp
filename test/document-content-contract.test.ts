/** Lock document content inputs to the published NiftyPM OpenAPI contracts (v3 Markdown + legacy v1.0 personal docs). */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { registerDocumentsTools } from "../src/tools/documents.js";
import { createMockClient, createMockServer } from "./helpers.js";

const v1Api = JSON.parse(
  readFileSync(new URL("./fixtures/nifty-document-content-schemas.json", import.meta.url), "utf8"),
) as { requests: Record<string, { content: { type: string } }> };

const v3Spec = JSON.parse(
  readFileSync(new URL("../docs/api/v3-openapi-source.json", import.meta.url), "utf8"),
) as {
  paths: Record<string, any>;
  components: { schemas: Record<string, { properties: Record<string, { type: string }> }> };
};

const markdownContent = "# Report\n\n- **Aggregate results** (1,123 pages)\n";

describe("v3 Markdown document content contracts", () => {
  describe("niftypm_create_document content contract", () => {
    const server = createMockServer();
    const client = createMockClient();
    registerDocumentsTools(
      server,
      client as unknown as Parameters<typeof registerDocumentsTools>[1],
      [],
    );
    const tool = server.getTool("niftypm_create_document")!;

    it("advertises the same string type as v3 POST /documents", () => {
      const upstreamContent = v3Spec.components.schemas.documentCreate.properties.content;
      const advertised = z.toJSONSchema(tool.parameters);
      expect(upstreamContent.type).toBe("string");
      expect(advertised.properties?.content?.type).toBe(upstreamContent.type);
    });

    it("validates Markdown content and forwards it via v3Post /documents", async () => {
      const parsed = tool.parameters.parse({
        name: "Report",
        project_id: "project-1",
        content: markdownContent,
      });
      await tool.execute(parsed);
      expect(client.v3Post).toHaveBeenLastCalledWith("/documents", {
        name: "Report",
        projectId: "project-1",
        content: markdownContent,
      });
    });

    it("keeps omitted optional content out of the request", async () => {
      const parsed = tool.parameters.parse({ name: "Report", project_id: "project-1" });
      await tool.execute(parsed);
      expect(client.v3Post.mock.calls.at(-1)![1]).not.toHaveProperty("content");
    });

    it.each([{ blocks: [] }, [], null, 42, true])(
      "rejects non-string content %j",
      (invalid) => {
        expect(
          tool.parameters.safeParse({
            name: "Report",
            project_id: "project-1",
            content: invalid,
          }).success,
        ).toBe(false);
      },
    );
  });

  describe("niftypm_update_document content contract", () => {
    const server = createMockServer();
    const client = createMockClient();
    registerDocumentsTools(
      server,
      client as unknown as Parameters<typeof registerDocumentsTools>[1],
      [],
    );
    const tool = server.getTool("niftypm_update_document")!;

    it("advertises the same string type as v3 POST /documents/{id}/append", () => {
      const upstreamContent =
        v3Spec.paths["/documents/{id}/append"].post.requestBody.content["application/json"].schema
          .properties.content;
      const advertised = z.toJSONSchema(tool.parameters);
      expect(upstreamContent.type).toBe("string");
      expect(advertised.properties?.content?.type).toBe(upstreamContent.type);
    });

    it("validates Markdown content and forwards it via v3Post /documents/:id/append", async () => {
      const parsed = tool.parameters.parse({
        document_id: "doc-1",
        content: markdownContent,
      });
      await tool.execute(parsed);
      expect(client.v3Post).toHaveBeenLastCalledWith("/documents/doc-1/append", {
        content: markdownContent,
      });
    });

    it("keeps omitted optional content out of metadata-only PATCH requests", async () => {
      const parsed = tool.parameters.parse({ document_id: "doc-1", title: "Report" });
      await tool.execute(parsed);
      expect(client.v3Patch).toHaveBeenLastCalledWith("/documents/doc-1", { name: "Report" });
      expect(client.v3Patch.mock.calls.at(-1)![1]).not.toHaveProperty("content");
    });

    it.each([{ blocks: [] }, [], null, 42, true])(
      "rejects non-string content %j",
      (invalid) => {
        expect(
          tool.parameters.safeParse({ document_id: "doc-1", content: invalid }).success,
        ).toBe(false);
      },
    );
  });
});

describe("niftypm_create_personal_document content contract (legacy v1.0)", () => {
  const server = createMockServer();
  const client = createMockClient();
  registerDocumentsTools(
    server,
    client as unknown as Parameters<typeof registerDocumentsTools>[1],
    [],
  );
  const tool = server.getTool("niftypm_create_personal_document")!;
  const content = {
    blocks: [{ text: "Aggregate results", attributes: { bold: true } }],
    metadata: { pages: 1123, approved: true, optional: null },
  };

  it("advertises the same object type as the upstream v1.0 API schema", () => {
    const upstreamContent = v1Api.requests["POST /api/v1.0/docs/personal"].content;
    const advertised = z.toJSONSchema(tool.parameters);
    expect(upstreamContent.type).toBe("object");
    expect(advertised.properties?.content?.type).toBe(upstreamContent.type);
  });

  it("validates structured content and forwards it without conversion", async () => {
    const parsed = tool.parameters.parse({ title: "Report", content });
    await tool.execute(parsed);
    expect(client.post).toHaveBeenLastCalledWith("/api/v1.0/docs/personal", {
      title: "Report",
      content,
    });
  });

  it("keeps omitted optional content out of the request", async () => {
    const parsed = tool.parameters.parse({ title: "Report" });
    await tool.execute(parsed);
    expect(client.post.mock.calls.at(-1)![1]).not.toHaveProperty("content");
  });

  it.each(["plain Markdown", [], null, 42, true])(
    "rejects non-object content %j",
    (invalid) => {
      expect(
        tool.parameters.safeParse({ title: "Report", content: invalid }).success,
      ).toBe(false);
    },
  );
});
