import { mkdtemp, mkdir, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeRequest } from "../src/normalize.js";
import { parseImageRequest } from "../src/schema.js";
import { makePng } from "./helpers.js";

async function config() {
  const root = await mkdtemp(join(tmpdir(), "image-mcp-"));
  return { root, value: { projectRoot: root, outputDir: join(root, "output/imagegen"), allowedInputRoots: [root], requestTimeoutMs: 1000, defaultModel: "gpt-image-2" } };
}

describe("request normalization", () => {
  it("requires canonical base, state, count and chroma for pet rows", async () => {
    const { value } = await config();
    await expect(normalizeRequest(parseImageRequest({ prompt: "row", task_type: "pet-row" }), value)).rejects.toThrow(/state_id/);
  });

  it("rejects pet row n greater than one", async () => {
    const { root, value } = await config();
    const image = join(root, "base.png"); await makePng(image);
    const request = parseImageRequest({ prompt: "row", task_type: "pet-row", state_id: "idle", expected_frame_count: 6,
      background: "chroma-key", n: 2, input_images: [{ path: image, role: "canonical-base" }] });
    await expect(normalizeRequest(request, value)).rejects.toThrow(/n 必须为 1/);
  });

  it("preserves input image order and roles", async () => {
    const { root, value } = await config();
    const base = join(root, "base.png"); const guide = join(root, "guide.png");
    await makePng(base); await makePng(guide, { background: "#ffffff" });
    const normalized = await normalizeRequest(parseImageRequest({
      prompt: "row", task_type: "pet-row", state_id: "idle", expected_frame_count: 6,
      background: "chroma-key", input_images: [{ path: base, role: "canonical-base" }, { path: guide, role: "layout-guide" }],
    }), value);
    expect(normalized.inputImages.map((image) => image.role)).toEqual(["canonical-base", "layout-guide"]);
  });

  it("rejects a symlink that escapes the allowed root", async () => {
    const { root, value } = await config();
    const outside = await mkdtemp(join(tmpdir(), "outside-"));
    const target = join(outside, "secret.png"); await makePng(target);
    await mkdir(join(root, "refs")); const linked = join(root, "refs/linked.png"); await symlink(target, linked);
    await expect(normalizeRequest(parseImageRequest({ prompt: "x", input_images: [{ path: linked, role: "style-reference" }] }), value)).rejects.toThrow(/不在允许/);
  });

  it("rejects non-whitelisted provider options and unsupported transparency", async () => {
    const { value } = await config();
    await expect(normalizeRequest(parseImageRequest({ prompt: "x", provider_options: { baseURL: "https://evil" } }), value)).rejects.toThrow(/白名单/);
    await expect(normalizeRequest(parseImageRequest({ prompt: "x", background: "transparent" }), value)).rejects.toThrow(/不支持 transparent/);
  });
});
