import { describe, expect, it } from "vitest";
import { buildFinalPrompt } from "../src/prompt.js";
import { parseImageRequest } from "../src/schema.js";

describe("prompt normalization", () => {
  it("merges identity, negative prompt, state and chroma constraints", () => {
    const result = buildFinalPrompt(parseImageRequest({
      prompt: "Create six poses.", task_type: "pet-row", state_id: "idle", expected_frame_count: 6,
      background: "chroma-key", chroma_key_color: "#00ffff", negative_prompt: "extra props",
      identity_lock: "same beagle", input_images: [{ path: "/tmp/base.png", role: "canonical-base" }],
    }));
    expect(result.prompt).toContain("Identity lock (mandatory):\nsame beagle");
    expect(result.prompt).toContain("exact frame count 6");
    expect(result.prompt).toContain("#00FFFF");
    expect(result.prompt).toContain("Avoid:\nextra props");
    expect(result.negativePromptMode).toBe("merged");
  });
});
