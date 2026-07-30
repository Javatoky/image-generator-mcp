import type { ImageProviderCapabilities, ModelCapabilities } from "./types.js";

const GPT_IMAGE_SIZES = ["1024x1024", "1536x1024", "1024x1536", "auto"] as const;
const GPT_IMAGE_QUALITIES = ["low", "medium", "high", "auto"] as const;
const GPT_IMAGE_FORMATS = ["png", "webp", "jpeg"] as const;

export const IMAGE_SIZE_VALUES = GPT_IMAGE_SIZES;

// OpenAI 官方模型能力矩阵
export const openAiCapabilities: ImageProviderCapabilities = {
  provider: "openai",
  models: {
    "gpt-image-2": {
      generate: true, edit: true, multiImage: true, sizes: GPT_IMAGE_SIZES,
      qualities: GPT_IMAGE_QUALITIES, outputFormats: GPT_IMAGE_FORMATS,
      backgrounds: ["opaque"], inputFidelity: [], maxN: 4,
    },
    "gpt-image-1.5": {
      generate: true, edit: true, multiImage: true, sizes: GPT_IMAGE_SIZES,
      qualities: GPT_IMAGE_QUALITIES, outputFormats: GPT_IMAGE_FORMATS,
      backgrounds: ["opaque", "transparent"], inputFidelity: ["low", "high"], maxN: 4,
    },
    "gpt-image-1": {
      generate: true, edit: true, multiImage: true, sizes: GPT_IMAGE_SIZES,
      qualities: GPT_IMAGE_QUALITIES, outputFormats: GPT_IMAGE_FORMATS,
      backgrounds: ["opaque", "transparent"], inputFidelity: ["low", "high"], maxN: 4,
    },
    "gpt-image-1-mini": {
      generate: true, edit: true, multiImage: true, sizes: GPT_IMAGE_SIZES,
      qualities: GPT_IMAGE_QUALITIES, outputFormats: GPT_IMAGE_FORMATS,
      backgrounds: ["opaque"], inputFidelity: ["low", "high"], maxN: 4,
    },
    "chatgpt-image-latest": {
      generate: true, edit: true, multiImage: true, sizes: GPT_IMAGE_SIZES,
      qualities: GPT_IMAGE_QUALITIES, outputFormats: GPT_IMAGE_FORMATS,
      backgrounds: ["opaque", "transparent"], inputFidelity: ["low", "high"], maxN: 4,
    },
  },
};

// 兼容 OpenAI API 的第三方服务商通用能力（宽松）
export const COMPATIBLE_PROVIDER_CAPABILITIES: ModelCapabilities = {
  generate: true,
  edit: true,
  multiImage: true,
  sizes: GPT_IMAGE_SIZES,
  qualities: GPT_IMAGE_QUALITIES,
  outputFormats: GPT_IMAGE_FORMATS,
  backgrounds: ["opaque", "transparent"],
  inputFidelity: ["low", "high"],
  maxN: 4,
};

export const DEFAULT_IMAGE_MODEL = "gpt-image-2";

/**
 * 获取模型能力
 * - 官方模型：返回精确配置的能力
 * - 第三方兼容模型（设置了 OPENAI_BASE_URL）：返回宽松的通用能力配置
 */
export function getModelCapabilities(model: string, useCompatibleMode: boolean = false) {
  const exact = openAiCapabilities.models[model];
  if (exact) return exact;
  if (useCompatibleMode) return COMPATIBLE_PROVIDER_CAPABILITIES;
  return undefined;
}
