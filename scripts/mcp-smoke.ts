import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";

const projectRoot = resolve(process.env.IMAGE_PROJECT_ROOT || process.cwd());
const serverPath = join(projectRoot, "dist/scripts/mock-server.js");
const sourceServerPath = join(projectRoot, "scripts/mock-server.ts");
const useSource = process.env.MCP_SMOKE_SOURCE === "1";
const transport = new StdioClientTransport({
  command: process.execPath,
  args: useSource ? [join(projectRoot, "node_modules/tsx/dist/cli.mjs"), sourceServerPath] : [serverPath],
  cwd: projectRoot,
  stderr: "pipe",
});
const client = new Client({ name: "image-generator-smoke", version: "1.0.0" });

try {
  await client.connect(transport);
  const tools = await client.listTools();
  if (!tools.tools.some((tool) => tool.name === "generate_image")) throw new Error("generate_image missing from tools/list");
  const result = await client.callTool({
    name: "generate_image",
    arguments: {
      prompt: "mock hatch-pet base",
      task_type: "pet-base",
      background: "chroma-key",
      chroma_key_color: "#00FF00",
      output_name: "mcp-smoke-base",
    },
  });
  if (result.isError) throw new Error("mock generate_image returned isError");
  process.stdout.write(JSON.stringify({ initialize: "passed", tools_list: tools.tools.map((tool) => tool.name), tool_call: "passed" }) + "\n");
} finally {
  await client.close();
}
