import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { loadConfig, type AppConfig } from "./config.js";
import { OpenAIImageProvider } from "./providers/openai.js";
import { imageRequestSchema, imageToolOutputSchema } from "./schema.js";
import { ImageGenerationService, type ProviderFactory } from "./service.js";

export function createImageGeneratorServer(options?: { config?: AppConfig; providerFactory?: ProviderFactory }): McpServer {
  const config = options?.config ?? loadConfig();
  const providerFactory = options?.providerFactory ?? (() => new OpenAIImageProvider({
    ...(process.env.OPENAI_API_KEY ? { apiKey: process.env.OPENAI_API_KEY } : {}),
    ...(process.env.OPENAI_BASE_URL ? { baseURL: process.env.OPENAI_BASE_URL } : {}),
    timeoutMs: config.requestTimeoutMs,
    connectTimeoutMs: config.connectTimeoutMs ?? 30_000,
    httpTransport: config.httpTransport ?? "auto",
  }));
  const service = new ImageGenerationService(config, providerFactory);
  const server = new McpServer({ name: "image-generator", version: "1.0.0" });

  server.registerTool(
    "generate_image",
    {
      title: "生成图片",
      description: "使用经过能力校验的图像提供商生成图片，支持 hatch-pet 主造型、参考图身份保持和单动作行色键源图。",
      inputSchema: imageRequestSchema,
      outputSchema: imageToolOutputSchema,
    },
    async (args, extra) => {
      const result = await service.execute(args, extra.mcpReq.signal);
      if (!result.ok) {
        return {
          isError: true,
          structuredContent: result,
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        };
      }
      const primary = result.outputs[0]?.path ?? "";
      const note = result.validation.status === "passed"
        ? "文件已解码并通过基础格式、尺寸与背景检查；角色身份和动作语义仍需视觉验收。"
        : `文件已保存，但基础检查需要人工复核：${result.validation.warnings.join("；")}`;
      return {
        structuredContent: result,
        content: [
          { type: "text", text: `selected_source=${primary}\nqa_note=${note}` },
          { type: "text", text: JSON.stringify(result, null, 2) },
        ],
      };
    },
  );

  return server;
}

export async function runStdioServer(): Promise<void> {
  const server = createImageGeneratorServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  process.stderr.write("image-generator MCP server running on stdio\n");
}
