import OpenAI, { toFile } from "openai";
import { ImageToolError } from "../errors.js";
import { openAiCapabilities } from "../capabilities.js";
import { createCurlFetch, resolveHttpTransport, type HttpTransport } from "../transports/curl-fetch.js";
import type { ImageProvider, NormalizedImageRequest, ProviderImageResult } from "../types.js";

interface OpenAIProviderOptions {
  apiKey?: string;
  baseURL?: string;
  timeoutMs: number;
  connectTimeoutMs?: number;
  httpTransport?: HttpTransport;
  client?: OpenAI;
}

export class OpenAIImageProvider implements ImageProvider {
  readonly id = "openai" as const;
  private readonly client: OpenAI;

  constructor(options: OpenAIProviderOptions) {
    if (!options.client && !options.apiKey) {
      throw new ImageToolError(
        "OPENAI_API_KEY_MISSING",
        "缺少 OPENAI_API_KEY。请在启动 MCP 服务的环境中设置，不要把密钥写入项目。",
        "configuration",
        false,
        "设置 OPENAI_API_KEY 后重启 Codex 或重新连接 MCP 服务。",
      );
    }
    const transport = resolveHttpTransport(options.httpTransport ?? "auto", options.baseURL);
    this.client = options.client ?? new OpenAI({
      apiKey: options.apiKey,
      ...(options.baseURL ? { baseURL: options.baseURL } : {}),
      timeout: options.timeoutMs,
      maxRetries: 2,
      ...(transport === "curl" ? {
        fetch: createCurlFetch({
          connectTimeoutMs: options.connectTimeoutMs ?? 30_000,
          requestTimeoutMs: options.timeoutMs,
        }),
      } : {}),
    });
  }

  capabilities() {
    return openAiCapabilities;
  }

  async generate(request: NormalizedImageRequest, signal?: AbortSignal): Promise<ProviderImageResult> {
    try {
      const common = {
        model: request.model,
        prompt: request.prompt,
        n: request.n,
        size: request.size as "1024x1024" | "1536x1024" | "1024x1536" | "auto",
        quality: request.quality,
        output_format: request.outputFormat,
        background: request.providerBackground,
        ...request.providerOptions,
      };
      const response = request.inputImages.length > 0
        ? await this.client.images.edit({
            ...common,
            image: await Promise.all(request.inputImages.map((input, index) =>
              toFile(input.buffer, `input-${String(index + 1).padStart(2, "0")}.${extensionForMime(input.mimeType)}`, { type: input.mimeType }),
            )),
            ...(request.inputFidelity ? { input_fidelity: request.inputFidelity } : {}),
          }, signal ? { signal } : undefined)
        : await this.client.images.generate(common, signal ? { signal } : undefined);

      const images = response.data?.map((image) => ({
        ...(image.b64_json ? { b64Json: image.b64_json } : {}),
        ...(image.url ? { url: image.url } : {}),
      })) ?? [];
      if (images.length === 0) {
        throw new ImageToolError("PROVIDER_EMPTY_IMAGE", "OpenAI 没有返回图片数据。", "provider-response", true, "稍后重试或简化提示词。");
      }
      const requestId = (response as { _request_id?: string })._request_id;
      return { model: request.model, images, ...(requestId ? { requestId } : {}) };
    } catch (error) {
      if (error instanceof ImageToolError) throw error;
      if (signal?.aborted) {
        throw new ImageToolError("REQUEST_CANCELLED", "图像生成请求已取消。", "provider-request", false);
      }
      if (error instanceof OpenAI.APIConnectionTimeoutError) {
        throw new ImageToolError(
          "OPENAI_CONNECTION_TIMEOUT",
          "图像提供商连接或响应超时。",
          "provider-request",
          true,
          "检查上游服务状态、网络和 IMAGE_REQUEST_TIMEOUT_MS 后重试。",
        );
      }
      if (error instanceof OpenAI.APIConnectionError) {
        const cause = (error as Error & { cause?: unknown }).cause;
        const causeCode = typeof cause === "object" && cause !== null && "code" in cause
          ? String((cause as { code?: unknown }).code ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 80)
          : "";
        throw new ImageToolError(
          "OPENAI_CONNECTION_ERROR",
          `无法连接图像提供商${causeCode ? `，底层错误码 ${causeCode}` : ""}。`,
          "provider-request",
          true,
          "检查 Base URL、网络和上游服务状态；第三方兼容服务可设置 IMAGE_HTTP_TRANSPORT=curl。",
        );
      }
      if (error instanceof OpenAI.APIError) {
        const retryable = error.status === 408 || error.status === 409 || error.status === 429 || (error.status ?? 0) >= 500;
        throw new ImageToolError(
          `OPENAI_${error.status ?? "API"}_ERROR`,
          `OpenAI 图像请求失败：HTTP ${error.status ?? "unknown"}${error.code ? `，错误码 ${String(error.code).slice(0, 80)}` : ""}。`,
          "provider-request",
          retryable,
          retryable ? "稍后重试；若持续失败，请检查账户限额和网络。" : "检查模型、参数和输入图片是否受支持。",
        );
      }
      throw new ImageToolError("OPENAI_NETWORK_ERROR", "OpenAI 图像请求发生网络或连接错误。", "provider-request", true, "检查网络与 MCP 环境变量后重试。");
    }
  }
}

function extensionForMime(mime: string): string {
  if (mime === "image/jpeg") return "jpg";
  if (mime === "image/webp") return "webp";
  return "png";
}
