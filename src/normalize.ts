import { DEFAULT_IMAGE_MODEL, getModelCapabilities } from "./capabilities.js";
import type { AppConfig } from "./config.js";
import { ImageToolError } from "./errors.js";
import { buildFinalPrompt } from "./prompt.js";
import type { ImageRequest } from "./schema.js";
import { resolveInputImage, sha256 } from "./security.js";
import type { NormalizedImageRequest } from "./types.js";

const OPENAI_PROVIDER_OPTIONS = new Set(["moderation"]);

export async function normalizeRequest(request: ImageRequest, config: AppConfig): Promise<NormalizedImageRequest> {
  validateTaskContract(request);
  const model = request.model || config.defaultModel || DEFAULT_IMAGE_MODEL;
  const provider = request.provider;
  validateProviderOptions(request.provider_options, config.useCompatibleProvider);
  const capabilities = getModelCapabilities(model, config.useCompatibleProvider);
  if (!capabilities) {
    throw new ImageToolError("MODEL_UNSUPPORTED", `未配置模型 ${model} 的安全能力矩阵。`, "capability-validation", false, config.useCompatibleProvider ? "第三方兼容模式已启用，请确认模型名称是否正确，或设置 IMAGE_MODEL。" : "使用 README 能力表中的模型，或设置 OPENAI_BASE_URL 启用第三方兼容模式。");
  }
  if (!capabilities.sizes.includes(request.size)) {
    throw new ImageToolError("SIZE_UNSUPPORTED", `模型 ${model} 不支持尺寸 ${request.size}。`, "capability-validation");
  }
  if (!capabilities.qualities.includes(request.quality)) {
    throw new ImageToolError("QUALITY_UNSUPPORTED", `模型 ${model} 不支持质量参数 ${request.quality}。`, "capability-validation");
  }
  if (!capabilities.outputFormats.includes(request.output_format)) {
    throw new ImageToolError("FORMAT_UNSUPPORTED", `模型 ${model} 不支持输出格式 ${request.output_format}。`, "capability-validation");
  }
  if (request.n > capabilities.maxN) {
    throw new ImageToolError("COUNT_UNSUPPORTED", `模型 ${model} 单次最多生成 ${capabilities.maxN} 张图片。`, "capability-validation");
  }
  const providerBackground = request.background === "chroma-key" ? "opaque" : request.background;
  if (!capabilities.backgrounds.includes(providerBackground)) {
    throw new ImageToolError("BACKGROUND_UNSUPPORTED", `模型 ${model} 不支持 ${request.background} 背景。`, "capability-validation", false, "改用受支持的模型或显式选择 chroma-key。不得依赖静默降级。");
  }
  if (request.input_fidelity && !capabilities.inputFidelity.includes(request.input_fidelity)) {
    throw new ImageToolError("INPUT_FIDELITY_UNSUPPORTED", `模型 ${model} 不支持 input_fidelity=${request.input_fidelity}。`, "capability-validation");
  }
  if (request.input_images.length > 0 && !capabilities.edit) {
    throw new ImageToolError("REFERENCE_IMAGES_UNSUPPORTED", `模型 ${model} 不支持参考图编辑。`, "capability-validation");
  }
  if (request.input_images.length > 1 && !capabilities.multiImage) {
    throw new ImageToolError("MULTI_IMAGE_UNSUPPORTED", `模型 ${model} 不支持多张参考图。`, "capability-validation");
  }

  const inputImages = [];
  for (const input of request.input_images) {
    inputImages.push(await resolveInputImage(input, config.allowedInputRoots));
  }
  const prompt = buildFinalPrompt(request);
  return {
    raw: request,
    prompt: prompt.prompt,
    promptSha256: sha256(prompt.prompt),
    negativePromptMode: prompt.negativePromptMode,
    identityLockApplied: prompt.identityLockApplied,
    productionConstraintsApplied: prompt.productionConstraintsApplied,
    provider,
    model,
    size: request.size,
    quality: request.quality,
    outputFormat: request.output_format,
    requestedBackground: request.background,
    providerBackground,
    ...(request.background === "chroma-key" ? { chromaKeyColor: (request.chroma_key_color ?? "#00FF00").toUpperCase() } : {}),
    n: request.n,
    ...(request.input_fidelity ? { inputFidelity: request.input_fidelity } : {}),
    providerOptions: normalizeProviderOptions(request.provider_options),
    inputImages,
  };
}

function validateTaskContract(request: ImageRequest): void {
  if (request.background === "chroma-key" && request.output_format !== "png" && request.output_format !== "webp") {
    throw new ImageToolError("CHROMA_FORMAT_INVALID", "色键源图只允许 PNG 或 WebP，避免 JPEG 压缩破坏纯色边缘。", "parameter-validation");
  }
  if (request.task_type === "pet-row") {
    if (!request.state_id || !request.expected_frame_count) {
      throw new ImageToolError("PET_ROW_FIELDS_MISSING", "pet-row 必须提供 state_id 和 expected_frame_count。", "parameter-validation");
    }
    if (request.n !== 1) {
      throw new ImageToolError("PET_ROW_COUNT_INVALID", "pet-row 的 n 必须为 1；每个动作状态应独立调用。", "parameter-validation");
    }
    if (!request.input_images.some((image) => image.role === "canonical-base")) {
      throw new ImageToolError("CANONICAL_BASE_REQUIRED", "pet-row 必须包含 role=canonical-base 的输入图片。", "parameter-validation");
    }
    if (request.background !== "chroma-key") {
      throw new ImageToolError("PET_ROW_CHROMA_REQUIRED", "pet-row 必须使用 background=chroma-key，以供 hatch-pet 确定性提取。", "parameter-validation");
    }
  }
  if (request.task_type === "pet-base") {
    if (request.n !== 1) {
      throw new ImageToolError("PET_BASE_COUNT_INVALID", "pet-base 的 n 必须为 1。", "parameter-validation");
    }
    if (request.background !== "chroma-key") {
      throw new ImageToolError("PET_BASE_CHROMA_REQUIRED", "pet-base 必须使用 background=chroma-key，以建立可复用的透明桌宠主造型。", "parameter-validation");
    }
  }
}

function validateProviderOptions(options: Record<string, unknown>, useCompatibleMode: boolean): void {
  for (const key of Object.keys(options)) {
    if (!OPENAI_PROVIDER_OPTIONS.has(key)) {
      // 兼容模式下只警告，不拒绝
      if (!useCompatibleMode) {
        throw new ImageToolError("PROVIDER_OPTION_FORBIDDEN", `provider_options.${key} 不在 openai 白名单中。`, "parameter-validation");
      }
    }
  }
  if ("moderation" in options && !["auto", "low"].includes(String(options.moderation))) {
    if (!useCompatibleMode) {
      throw new ImageToolError("PROVIDER_OPTION_INVALID", "provider_options.moderation 只允许 auto 或 low。", "parameter-validation");
    }
  }
}

function normalizeProviderOptions(options: Record<string, unknown>): { moderation?: "auto" | "low" } {
  return "moderation" in options ? { moderation: String(options.moderation) as "auto" | "low" } : {};
}
