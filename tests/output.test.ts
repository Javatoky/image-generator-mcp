import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { persistGeneratedImage } from "../src/output.js";
import type { NormalizedImageRequest } from "../src/types.js";
import { makePetRowPng } from "./helpers.js";

function rowRequest(): NormalizedImageRequest {
  return {
    raw: { prompt: "idle", provider: "openai", size: "auto", quality: "high", output_format: "png",
      background: "chroma-key", chroma_key_color: "#00FF00", n: 1, output_name: "beagle-idle", provider_options: {},
      input_images: [{ path: "/base.png", role: "canonical-base" }], task_type: "pet-row", state_id: "idle", expected_frame_count: 6 },
    prompt: "idle", promptSha256: "hash", negativePromptMode: "none", identityLockApplied: true,
    productionConstraintsApplied: true, provider: "openai", model: "gpt-image-2", size: "auto", quality: "high",
    outputFormat: "png", requestedBackground: "chroma-key", providerBackground: "opaque", chromaKeyColor: "#00FF00",
    n: 1, providerOptions: {}, inputImages: [],
  };
}

describe("output persistence and validation", () => {
  it("validates chroma corners, estimates row regions and versions files", async () => {
    const outputDir = await mkdtemp(join(tmpdir(), "image-output-"));
    const b64 = (await makePetRowPng()).toString("base64");
    const first = await persistGeneratedImage(b64, outputDir, rowRequest(), 0);
    const second = await persistGeneratedImage(b64, outputDir, rowRequest(), 0);
    expect(first.validation).toMatchObject({ status: "passed", chroma_key_border_match: true, estimated_frame_regions: 6 });
    expect(first.validation.foreground_coverage).toBeGreaterThan(0.01);
    expect(first.output.path).toMatch(/beagle-idle\.png$/);
    expect(second.output.path).toMatch(/beagle-idle-v2\.png$/);
  });

  it("rejects corrupt provider output", async () => {
    const outputDir = await mkdtemp(join(tmpdir(), "image-output-"));
    await expect(persistGeneratedImage(Buffer.from("not image").toString("base64"), outputDir, rowRequest(), 0)).rejects.toThrow(/无法解码/);
  });
});
