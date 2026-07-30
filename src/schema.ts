import { z } from "zod";
import { IMAGE_SIZE_VALUES } from "./capabilities.js";
import { ImageToolError } from "./errors.js";

export const inputImageRoleSchema = z.enum([
  "identity-reference",
  "canonical-base",
  "layout-guide",
  "style-reference",
  "edit-target",
  "supporting-reference",
]);

export const stateIdSchema = z.enum([
  "idle",
  "running-right",
  "running-left",
  "waving",
  "jumping",
  "failed",
  "waiting",
  "running",
  "review",
]);

const providerOptionsSchema = z.record(z.string(), z.unknown()).default({});

export const imageRequestSchema = z.object({
  prompt: z.string().trim().min(1, "prompt 不能为空").max(40_000, "prompt 不能超过 40000 个字符"),
  provider: z.literal("openai").default("openai"),
  model: z.string().trim().min(1).max(100).optional(),
  size: z.enum(IMAGE_SIZE_VALUES).default("1024x1024"),
  quality: z.enum(["low", "medium", "high", "auto"]).default("auto"),
  output_format: z.enum(["png", "webp", "jpeg"]).default("png"),
  background: z.enum(["opaque", "transparent", "chroma-key"]).default("opaque"),
  chroma_key_color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "chroma_key_color 必须是 #RRGGBB").optional(),
  n: z.number().int().min(1).max(4).default(1),
  output_name: z.string().trim().min(1).max(120).optional(),
  negative_prompt: z.string().trim().max(20_000).optional(),
  provider_options: providerOptionsSchema,
  input_images: z.array(z.object({
    path: z.string().min(1, "参考图 path 不能为空"),
    role: inputImageRoleSchema,
  })).max(8, "最多允许 8 张参考图").default([]),
  task_type: z.enum(["general", "pet-base", "pet-row"]).default("general"),
  identity_lock: z.string().trim().max(10_000).optional(),
  state_id: stateIdSchema.optional(),
  expected_frame_count: z.number().int().min(2).max(16).optional(),
  input_fidelity: z.enum(["low", "high"]).optional(),
});

export type ImageRequest = z.infer<typeof imageRequestSchema>;

export const imageToolOutputSchema = z.object({ ok: z.boolean() }).catchall(z.unknown());

export function parseImageRequest(input: unknown): ImageRequest {
  const result = imageRequestSchema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new ImageToolError(
      "PARAMETER_VALIDATION_FAILED",
      `参数校验失败：${issue?.path.join(".") || "请求"} ${issue?.message || "格式不正确"}`,
      "parameter-validation",
    );
  }
  return result.data;
}
