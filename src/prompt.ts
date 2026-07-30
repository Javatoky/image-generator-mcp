import type { ImageRequest } from "./schema.js";
import { ImageToolError } from "./errors.js";

const STATE_GUIDANCE: Record<string, string> = {
  idle: "Show only visible quiet loop variation such as breathing, blinking, or a tiny head/body bob; do not make all frames identical.",
  "running-right": "Show a clearly alternating directional travel gait facing and moving right.",
  "running-left": "Show a clearly alternating directional travel gait facing and moving left.",
  waving: "Show waving through limb poses only; no wave marks or motion arcs.",
  jumping: "Show vertical motion through body position only; no ground, shadows, dust, or impact effects.",
  failed: "Show a failed or disappointed reaction; any effect must remain opaque and physically attached to the character.",
  waiting: "Show an expectant pose that clearly asks for user input, approval, or help.",
  running: "Show focused task processing or work; this is not literal foot-running or directional travel.",
  review: "Show focused review through lean, eyes, head tilt, or limb position; add no papers, magnifiers, code, text, or UI.",
};

const PET_PRODUCTION_CONSTRAINTS = [
  "Hatch-pet production constraints:",
  "Keep one complete character inside each frame slot with consistent identity, scale, palette, materials, proportions, silhouette, clothing, and fixed props.",
  "Keep neighboring poses separated and unclipped. Do not reproduce layout-guide boxes, borders, labels, frame numbers, center marks, or guide colors.",
  "No text, logos, watermark, scenery, floor, cast/contact shadow, glow, blur, smear, speed lines, motion arcs, dust, trails, or detached effects.",
  "Any allowed state effect must be opaque, touch or overlap the character silhouette, and remain part of the same extractable component.",
].join("\n");

export interface PromptResult {
  prompt: string;
  negativePromptMode: "merged" | "none";
  identityLockApplied: boolean;
  productionConstraintsApplied: boolean;
}

export function buildFinalPrompt(request: ImageRequest): PromptResult {
  const blocks = [request.prompt.trim()];
  let productionConstraintsApplied = false;

  if (request.input_images.length > 0) {
    blocks.push([
      "Input image roles in attached order:",
      ...request.input_images.map((image, index) => `${index + 1}. ${image.role}`),
      "Use each attached image only for its labeled role. Do not reproduce layout-guide marks in the result.",
    ].join("\n"));
  }

  if (request.identity_lock) {
    blocks.push(`Identity lock (mandatory):\n${request.identity_lock.trim()}`);
  }
  if (request.task_type === "pet-base") {
    productionConstraintsApplied = true;
    blocks.push(
      "Hatch-pet base: create exactly one centered full-body pet on a clean production background. Keep generous padding. No cropped body parts, extra characters, scenery, text, watermark, ground, shadow, or detached effects.",
    );
  }
  if (request.task_type === "pet-row") {
    productionConstraintsApplied = true;
    blocks.push(`State ${request.state_id}; exact frame count ${request.expected_frame_count}.\n${STATE_GUIDANCE[request.state_id ?? ""] ?? ""}`);
    blocks.push(PET_PRODUCTION_CONSTRAINTS);
  }
  if (request.background === "chroma-key") {
    productionConstraintsApplied = true;
    const color = (request.chroma_key_color ?? "#00FF00").toUpperCase();
    blocks.push([
      `Use a perfectly flat solid ${color} chroma-key background for later removal.`,
      "The background must be one uniform color with no gradient, texture, reflection, floor plane, or lighting variation.",
      `Do not use ${color} or a near-match anywhere in the subject, props, highlights, or effects.`,
      "Keep crisp separated edges and generous padding. No cast shadow, contact shadow, reflection, glow, watermark, or text.",
    ].join("\n"));
  }
  if (request.negative_prompt) {
    blocks.push(`Avoid:\n${request.negative_prompt.trim()}`);
  }

  const prompt = blocks.filter(Boolean).join("\n\n");
  if (prompt.length > 60_000) {
    throw new ImageToolError("FINAL_PROMPT_TOO_LONG", "合并后的最终提示词超过 60000 个字符，未进行静默截断。", "prompt-normalization");
  }
  return {
    prompt,
    negativePromptMode: request.negative_prompt ? "merged" : "none",
    identityLockApplied: Boolean(request.identity_lock),
    productionConstraintsApplied,
  };
}
