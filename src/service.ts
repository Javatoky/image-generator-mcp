import type { AppConfig } from "./config.js";
import { failureFromError, ImageToolError } from "./errors.js";
import { normalizeRequest } from "./normalize.js";
import { persistGeneratedImage } from "./output.js";
import { parseImageRequest } from "./schema.js";
import type { ImageProvider, ImageToolResult } from "./types.js";

export type ProviderFactory = () => ImageProvider;

export class ImageGenerationService {
  constructor(private readonly config: AppConfig, private readonly providerFactory: ProviderFactory) {}

  async execute(input: unknown, signal?: AbortSignal): Promise<ImageToolResult> {
    const startedAt = Date.now();
    try {
      const request = parseImageRequest(input);
      const normalized = await normalizeRequest(request, this.config);
      const provider = this.providerFactory();
      if (signal?.aborted) throw new ImageToolError("REQUEST_CANCELLED", "图像生成请求已取消。", "request", false);
      const response = await provider.generate(normalized, signal);
      if (response.images.length !== normalized.n) {
        throw new ImageToolError(
          "IMAGE_COUNT_MISMATCH",
          `请求 ${normalized.n} 张图片，但提供商返回 ${response.images.length} 张。`,
          "provider-response",
          true,
        );
      }

      const outputs = [];
      const validations = [];
      for (const [index, image] of response.images.entries()) {
        if (!image.b64Json) {
          throw new ImageToolError("IMAGE_DATA_MISSING", "提供商未返回可保存的 base64 图片数据。", "provider-response", true);
        }
        const saved = await persistGeneratedImage(image.b64Json, this.config.outputDir, normalized, index);
        outputs.push(saved.output);
        validations.push(saved.validation);
      }
      const warnings = validations.flatMap((validation) => validation.warnings);
      const validation = {
        status: warnings.length === 0 ? "passed" as const : "failed" as const,
        decodable: validations.every((item) => item.decodable),
        chroma_key_border_match: combineNullableBooleans(validations.map((item) => item.chroma_key_border_match)),
        transparent_corner_match: combineNullableBooleans(validations.map((item) => item.transparent_corner_match)),
        foreground_coverage: validations[0]?.foreground_coverage ?? null,
        estimated_frame_regions: validations[0]?.estimated_frame_regions ?? null,
        warnings,
      };
      const result = {
        ok: true as const,
        provider: normalized.provider,
        model: response.model,
        task_type: request.task_type,
        ...(request.state_id ? { state_id: request.state_id } : {}),
        outputs,
        input_images: normalized.inputImages.map((image) => ({ role: image.role, path: image.path, sha256: image.sha256 })),
        parameters: {
          size: normalized.size,
          quality: normalized.quality,
          output_format: normalized.outputFormat,
          background: normalized.requestedBackground,
          ...(normalized.chromaKeyColor ? { chroma_key_color: normalized.chromaKeyColor } : {}),
          n: normalized.n,
          ...(normalized.inputFidelity ? { input_fidelity: normalized.inputFidelity } : {}),
          provider_options: normalized.providerOptions,
        },
        prompt: {
          sha256: normalized.promptSha256,
          negative_prompt_mode: normalized.negativePromptMode,
          identity_lock_applied: normalized.identityLockApplied,
          production_constraints_applied: normalized.productionConstraintsApplied,
        },
        validation,
        duration_ms: Date.now() - startedAt,
        ...(response.requestId ? { request_id: response.requestId } : {}),
      };
      logEvent("image_generated", {
        provider: result.provider, model: result.model, taskType: result.task_type,
        stateId: result.state_id, size: normalized.size, count: outputs.length,
        durationMs: result.duration_ms, outputs: outputs.map((output) => output.path),
        promptSha256: result.prompt.sha256, validation: validation.status,
      });
      return result;
    } catch (error) {
      const failure = failureFromError(error, "request");
      logEvent("image_generation_failed", {
        code: failure.error.code, phase: failure.error.phase, retryable: failure.error.retryable,
      });
      return failure;
    }
  }
}

function combineNullableBooleans(values: Array<boolean | null>): boolean | null {
  const concrete = values.filter((value): value is boolean => value !== null);
  return concrete.length === 0 ? null : concrete.every(Boolean);
}

function logEvent(event: string, fields: Record<string, unknown>): void {
  process.stderr.write(`${JSON.stringify({ time: new Date().toISOString(), event, ...fields })}\n`);
}
