import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import sharp from "sharp";
import { ImageToolError } from "./errors.js";
import type { InputImageRole, ResolvedInputImage } from "./types.js";

const MAX_INPUT_BYTES = 20 * 1024 * 1024;
const MAX_INPUT_PIXELS = 64_000_000;

export function sha256(value: Buffer | string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function isWithin(root: string, target: string): boolean {
  const child = relative(root, target);
  return child === "" || (!child.startsWith("..") && !isAbsolute(child));
}

function detectMime(buffer: Buffer): ResolvedInputImage["mimeType"] | null {
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return "image/png";
  }
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP") {
    return "image/webp";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

export async function resolveInputImage(
  input: { path: string; role: InputImageRole },
  allowedRoots: string[],
): Promise<ResolvedInputImage> {
  if (!isAbsolute(input.path)) {
    throw new ImageToolError("INPUT_PATH_NOT_ABSOLUTE", "参考图必须使用绝对路径。", "input-validation");
  }

  let resolvedPath: string;
  let roots: string[];
  try {
    resolvedPath = await realpath(input.path);
    const rootResults = await Promise.allSettled(allowedRoots.map((root) => realpath(resolve(root))));
    roots = rootResults
      .filter((result): result is PromiseFulfilledResult<string> => result.status === "fulfilled")
      .map((result) => result.value);
  } catch {
    throw new ImageToolError("INPUT_NOT_FOUND", `参考图不存在或不可读取：${input.path}`, "input-validation");
  }

  if (!roots.some((root) => isWithin(root, resolvedPath))) {
    throw new ImageToolError("INPUT_PATH_FORBIDDEN", "参考图路径不在允许的只读目录中。", "input-validation");
  }

  const info = await stat(resolvedPath);
  if (!info.isFile()) {
    throw new ImageToolError("INPUT_NOT_FILE", "参考图路径不是普通文件。", "input-validation");
  }
  if (info.size <= 0 || info.size > MAX_INPUT_BYTES) {
    throw new ImageToolError("INPUT_SIZE_INVALID", "参考图必须非空且不超过 20 MB。", "input-validation");
  }

  const buffer = await readFile(resolvedPath);
  const mimeType = detectMime(buffer);
  if (!mimeType) {
    throw new ImageToolError("INPUT_FORMAT_INVALID", "参考图不是有效的 PNG、WebP 或 JPEG 文件。", "input-validation");
  }
  try {
    const metadata = await sharp(buffer, { failOn: "error" }).metadata();
    if (!metadata.width || !metadata.height || metadata.width * metadata.height > MAX_INPUT_PIXELS) {
      throw new Error("invalid dimensions");
    }
  } catch {
    throw new ImageToolError("INPUT_DECODE_FAILED", "参考图无法解码或像素尺寸超过限制。", "input-validation");
  }

  return { path: resolvedPath, role: input.role, mimeType, buffer, sha256: sha256(buffer) };
}

export function validateOutputName(value: string | undefined): string {
  if (!value) return `image-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const name = value.trim();
  if (
    name.startsWith(".") || name.includes("..") || /[\\/\x00-\x1f\x7f]/.test(name) ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(name)
  ) {
    throw new ImageToolError("OUTPUT_NAME_INVALID", "output_name 只能包含字母、数字、点、短横线和下划线，且不能包含路径。", "parameter-validation");
  }
  const base = name.replace(/\.(png|webp|jpe?g)$/i, "");
  if (!base || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(base)) {
    throw new ImageToolError("OUTPUT_NAME_INVALID", "output_name 是无效或保留的文件名。", "parameter-validation");
  }
  return base;
}
