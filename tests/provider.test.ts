import { describe, expect, it, vi } from "vitest";
import OpenAI from "openai";
import { OpenAIImageProvider } from "../src/providers/openai.js";
import type { NormalizedImageRequest } from "../src/types.js";

function request(overrides: Partial<NormalizedImageRequest> = {}): NormalizedImageRequest {
  return {
    raw: { prompt: "draw", provider: "openai", size: "1024x1024", quality: "high", output_format: "png", background: "opaque", n: 1, provider_options: {}, input_images: [], task_type: "general" },
    prompt: "draw", promptSha256: "hash", negativePromptMode: "none", identityLockApplied: false,
    productionConstraintsApplied: false, provider: "openai", model: "gpt-image-2", size: "1024x1024",
    quality: "high", outputFormat: "png", requestedBackground: "opaque", providerBackground: "opaque",
    n: 1, providerOptions: {}, inputImages: [], ...overrides,
  };
}

describe("OpenAI provider mapping", () => {
  it("uses generations for prompt-only requests", async () => {
    const generate = vi.fn().mockResolvedValue({ data: [{ b64_json: "abc" }] });
    const edit = vi.fn();
    const provider = new OpenAIImageProvider({ timeoutMs: 1000, client: { images: { generate, edit } } as unknown as OpenAI });
    await provider.generate(request());
    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ model: "gpt-image-2", prompt: "draw", output_format: "png" }), undefined);
    expect(edit).not.toHaveBeenCalled();
  });

  it("uses edits and preserves reference image order", async () => {
    const generate = vi.fn();
    const edit = vi.fn().mockResolvedValue({ data: [{ b64_json: "abc" }] });
    const provider = new OpenAIImageProvider({ timeoutMs: 1000, client: { images: { generate, edit } } as unknown as OpenAI });
    await provider.generate(request({
      model: "gpt-image-1.5", inputFidelity: "high",
      inputImages: [
        { path: "/a.png", role: "canonical-base", mimeType: "image/png", buffer: Buffer.from("a"), sha256: "a" },
        { path: "/b.png", role: "layout-guide", mimeType: "image/png", buffer: Buffer.from("b"), sha256: "b" },
      ],
    }));
    expect(edit).toHaveBeenCalledOnce();
    const args = edit.mock.calls[0]?.[0];
    expect(args.input_fidelity).toBe("high");
    expect(args.image).toHaveLength(2);
    expect(args.image[0].name).toBe("input-01.png");
    expect(args.image[1].name).toBe("input-02.png");
    expect(generate).not.toHaveBeenCalled();
  });

  it("reports provider connection timeouts explicitly", async () => {
    const generate = vi.fn().mockRejectedValue(new OpenAI.APIConnectionTimeoutError());
    const provider = new OpenAIImageProvider({
      timeoutMs: 1000,
      client: { images: { generate, edit: vi.fn() } } as unknown as OpenAI,
    });
    await expect(provider.generate(request())).rejects.toMatchObject({
      code: "OPENAI_CONNECTION_TIMEOUT",
      phase: "provider-request",
      retryable: true,
    });
  });
});
