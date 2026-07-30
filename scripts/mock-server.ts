import { join, resolve } from "node:path";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import sharp from "sharp";
import { createImageGeneratorServer } from "../src/server.js";
import { openAiCapabilities } from "../src/capabilities.js";
import type { ImageProvider } from "../src/types.js";

const projectRoot = resolve(process.env.IMAGE_PROJECT_ROOT || process.cwd());

const mockProvider: ImageProvider = {
  id: "openai",
  capabilities() { return openAiCapabilities; },
  async generate(request) {
    const png = await sharp({ create: { width: 1024, height: 1024, channels: 4, background: "#00ff00" } })
      .composite([{ input: Buffer.from('<svg width="400" height="500"><rect width="400" height="500" rx="120" fill="#ff3366"/></svg>'), left: 312, top: 262 }])
      .png()
      .toBuffer();
    return { model: request.model, images: [{ b64Json: png.toString("base64") }], requestId: "mock-request" };
  },
};

const server = createImageGeneratorServer({
  config: {
    projectRoot,
    outputDir: join(projectRoot, "output/imagegen"),
    allowedInputRoots: [projectRoot],
    requestTimeoutMs: 5_000,
    connectTimeoutMs: 5_000,
    httpTransport: "auto",
    defaultModel: "gpt-image-2",
  },
  providerFactory: () => mockProvider,
});

await server.connect(new StdioServerTransport());
