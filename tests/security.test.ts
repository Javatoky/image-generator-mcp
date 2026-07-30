import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { normalizeRequest } from "../src/normalize.js";
import { parseImageRequest } from "../src/schema.js";
import { ImageGenerationService } from "../src/service.js";
import type { ImageProvider } from "../src/types.js";

describe("security and logging", () => {
  it("rejects a fake PNG by file signature", async () => {
    const root = await mkdtemp(join(tmpdir(), "image-security-"));
    const fake = join(root, "fake.png"); await writeFile(fake, "not a png");
    const config = { projectRoot: root, outputDir: join(root, "output/imagegen"), allowedInputRoots: [root], requestTimeoutMs: 1000, defaultModel: "gpt-image-2" };
    await expect(normalizeRequest(parseImageRequest({ prompt: "x", input_images: [{ path: fake, role: "style-reference" }] }), config)).rejects.toThrow(/不是有效/);
  });

  it("does not log prompt, base64, or key-like values", async () => {
    const root = await mkdtemp(join(tmpdir(), "image-security-"));
    const secretPrompt = "PRIVATE_PROMPT_TEXT";
    const secretPayload = "c2stU0VDUkVUX0tFWV9WQUxVRQ==";
    const provider: ImageProvider = {
      id: "openai", capabilities: () => { throw new Error(); },
      generate: async () => ({ model: "gpt-image-2", images: [{ b64Json: secretPayload }] }),
    };
    const spy = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    const service = new ImageGenerationService({ projectRoot: root, outputDir: join(root, "output/imagegen"), allowedInputRoots: [root], requestTimeoutMs: 1000, defaultModel: "gpt-image-2" }, () => provider);
    await service.execute({ prompt: secretPrompt });
    const logged = spy.mock.calls.map((call) => String(call[0])).join("\n");
    spy.mockRestore();
    expect(logged).not.toContain(secretPrompt);
    expect(logged).not.toContain(secretPayload);
    expect(logged).not.toContain("SECRET_KEY_VALUE");
  });
});
