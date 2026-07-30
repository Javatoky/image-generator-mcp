import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ImageGenerationService } from "../src/service.js";
import { openAiCapabilities } from "../src/capabilities.js";
import type { ImageProvider, NormalizedImageRequest } from "../src/types.js";
import { makePetRowPng, makePng } from "./helpers.js";

class MockProvider implements ImageProvider {
  readonly id = "openai" as const;
  readonly calls: NormalizedImageRequest[] = [];
  constructor(private readonly result: Buffer) {}
  capabilities() { return openAiCapabilities; }
  async generate(request: NormalizedImageRequest) {
    this.calls.push(request);
    return { model: request.model, images: [{ b64Json: this.result.toString("base64") }] };
  }
}

describe("hatch-pet service integration", () => {
  it("runs mock pet-base then a grounded idle row without atlas synthesis", async () => {
    const root = await mkdtemp(join(tmpdir(), "image-service-"));
    const config = { projectRoot: root, outputDir: join(root, "output/imagegen"), allowedInputRoots: [root], requestTimeoutMs: 1000, defaultModel: "gpt-image-2" };
    const baseProvider = new MockProvider(await makePng(join(root, "mock-source.png"), { background: "#00ff00" }));
    const baseService = new ImageGenerationService(config, () => baseProvider);
    const base = await baseService.execute({ prompt: "beagle base", task_type: "pet-base", background: "chroma-key", output_name: "beagle-base" });
    expect(base.ok).toBe(true);
    if (!base.ok) return;

    const guide = join(root, "idle-guide.png"); await makePng(guide, { width: 480, height: 96, background: "#ffffff" });
    const rowProvider = new MockProvider(await makePetRowPng(6));
    const rowService = new ImageGenerationService(config, () => rowProvider);
    const row = await rowService.execute({
      prompt: "six idle poses", task_type: "pet-row", state_id: "idle", expected_frame_count: 6,
      background: "chroma-key", output_name: "beagle-idle", input_images: [
        { path: base.outputs[0]!.path, role: "canonical-base" }, { path: guide, role: "layout-guide" },
      ],
    });
    expect(row.ok).toBe(true);
    if (!row.ok) return;
    expect(row.outputs).toHaveLength(1);
    expect(row.outputs[0]?.path).toMatch(/\/output\/imagegen\/beagle-idle\.png$/);
    expect(rowProvider.calls[0]?.inputImages.map((image) => image.role)).toEqual(["canonical-base", "layout-guide"]);
    expect(rowProvider.calls[0]?.prompt).toContain("1. canonical-base\n2. layout-guide");
  });

  it("returns a structured error when the provider returns no image", async () => {
    const root = await mkdtemp(join(tmpdir(), "image-service-"));
    const provider: ImageProvider = { id: "openai", capabilities: () => { throw new Error(); }, generate: async () => ({ model: "gpt-image-2", images: [] }) };
    const service = new ImageGenerationService({ projectRoot: root, outputDir: join(root, "output/imagegen"), allowedInputRoots: [root], requestTimeoutMs: 1000, defaultModel: "gpt-image-2" }, () => provider);
    const result = await service.execute({ prompt: "x" });
    expect(result).toMatchObject({ ok: false, error: { code: "IMAGE_COUNT_MISMATCH", retryable: true } });
  });
});
