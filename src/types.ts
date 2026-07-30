import type { ImageRequest } from "./schema.js";

export type ProviderId = "openai";
export type TaskType = "general" | "pet-base" | "pet-row";
export type StateId =
  | "idle"
  | "running-right"
  | "running-left"
  | "waving"
  | "jumping"
  | "failed"
  | "waiting"
  | "running"
  | "review";
export type InputImageRole =
  | "identity-reference"
  | "canonical-base"
  | "layout-guide"
  | "style-reference"
  | "edit-target"
  | "supporting-reference";

export interface ModelCapabilities {
  generate: boolean;
  edit: boolean;
  multiImage: boolean;
  sizes: readonly string[];
  qualities: readonly string[];
  outputFormats: readonly string[];
  backgrounds: readonly ("opaque" | "transparent")[];
  inputFidelity: readonly ("low" | "high")[];
  maxN: number;
}

export interface ImageProviderCapabilities {
  provider: ProviderId;
  models: Record<string, ModelCapabilities>;
}

export interface ResolvedInputImage {
  path: string;
  role: InputImageRole;
  mimeType: "image/png" | "image/webp" | "image/jpeg";
  buffer: Buffer;
  sha256: string;
}

export interface NormalizedImageRequest {
  raw: ImageRequest;
  prompt: string;
  promptSha256: string;
  negativePromptMode: "native" | "merged" | "none";
  identityLockApplied: boolean;
  productionConstraintsApplied: boolean;
  provider: ProviderId;
  model: string;
  size: string;
  quality: "low" | "medium" | "high" | "auto";
  outputFormat: "png" | "webp" | "jpeg";
  requestedBackground: "opaque" | "transparent" | "chroma-key";
  providerBackground: "opaque" | "transparent";
  chromaKeyColor?: string;
  n: number;
  inputFidelity?: "low" | "high";
  providerOptions: { moderation?: "auto" | "low"; watermark?: boolean };
  inputImages: ResolvedInputImage[];
}

export interface ProviderImageResult {
  model: string;
  images: Array<{ b64Json?: string; url?: string }>;
  requestId?: string;
}

export interface OutputImageMetadata {
  path: string;
  mime_type: string;
  width: number;
  height: number;
  bytes: number;
  sha256: string;
  has_alpha: boolean;
}

export interface ImageValidation {
  status: "passed" | "failed";
  decodable: boolean;
  chroma_key_border_match: boolean | null;
  transparent_corner_match: boolean | null;
  foreground_coverage: number | null;
  estimated_frame_regions: number | null;
  warnings: string[];
}

export interface ImageToolSuccess {
  ok: true;
  provider: ProviderId;
  model: string;
  task_type: TaskType;
  state_id?: string;
  outputs: OutputImageMetadata[];
  input_images: Array<{ role: InputImageRole; path: string; sha256: string }>;
  parameters: Record<string, unknown>;
  prompt: {
    sha256: string;
    negative_prompt_mode: "native" | "merged" | "none";
    identity_lock_applied: boolean;
    production_constraints_applied: boolean;
  };
  validation: ImageValidation;
  duration_ms: number;
  request_id?: string;
}

export interface ImageToolFailure {
  ok: false;
  error: {
    code: string;
    message: string;
    phase: string;
    retryable: boolean;
    suggestion?: string;
  };
}

export type ImageToolResult = ImageToolSuccess | ImageToolFailure;

export interface ImageProvider {
  readonly id: ProviderId;
  capabilities(): ImageProviderCapabilities;
  generate(request: NormalizedImageRequest, signal?: AbortSignal): Promise<ProviderImageResult>;
}
