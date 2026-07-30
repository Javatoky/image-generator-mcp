import { randomUUID } from "node:crypto";
import { link, mkdir, open, unlink } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { ImageToolError } from "./errors.js";
import { sha256, validateOutputName } from "./security.js";
import type { ImageValidation, NormalizedImageRequest, OutputImageMetadata } from "./types.js";

interface PersistResult {
  output: OutputImageMetadata;
  validation: ImageValidation;
}

export async function persistGeneratedImage(
  b64Json: string,
  outputDir: string,
  request: NormalizedImageRequest,
  index: number,
): Promise<PersistResult> {
  let buffer: Buffer;
  try {
    if (!isStrictBase64(b64Json)) throw new Error("invalid base64");
    buffer = Buffer.from(b64Json, "base64");
  } catch {
    throw new ImageToolError("IMAGE_BASE64_INVALID", "提供商返回的图片不是有效 base64。", "provider-response", true);
  }
  if (buffer.length === 0) {
    throw new ImageToolError("IMAGE_EMPTY", "提供商返回了空图片。", "provider-response", true);
  }

  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(buffer, { failOn: "error" }).metadata();
  } catch {
    throw new ImageToolError("IMAGE_DECODE_FAILED", "提供商返回的数据无法解码为图片。", "output-validation", true);
  }
  if (!metadata.width || !metadata.height || !metadata.format) {
    throw new ImageToolError("IMAGE_METADATA_INVALID", "提供商返回的图片缺少有效尺寸或格式。", "output-validation", true);
  }
  const actualFormat = normalizeSharpFormat(metadata.format);
  if (actualFormat !== request.outputFormat) {
    throw new ImageToolError(
      "IMAGE_FORMAT_MISMATCH",
      `请求格式为 ${request.outputFormat}，但提供商返回 ${actualFormat}。`,
      "output-validation",
      true,
    );
  }

  const validation = await validateGeneratedImage(buffer, request, metadata);
  await mkdir(outputDir, { recursive: true });
  const baseName = validateOutputName(request.raw.output_name);
  const indexedName = request.n > 1 ? `${baseName}-${index + 1}` : baseName;
  const finalPath = await atomicVersionedWrite(outputDir, indexedName, request.outputFormat, buffer);
  return {
    output: {
      path: finalPath,
      mime_type: mimeForFormat(request.outputFormat),
      width: metadata.width,
      height: metadata.height,
      bytes: buffer.length,
      sha256: sha256(buffer),
      has_alpha: Boolean(metadata.hasAlpha),
    },
    validation,
  };
}

async function atomicVersionedWrite(outputDir: string, baseName: string, extension: string, buffer: Buffer): Promise<string> {
  const tempPath = join(outputDir, `.${baseName}-${randomUUID()}.tmp`);
  const handle = await open(tempPath, "wx", 0o600);
  try {
    await handle.writeFile(buffer);
    await handle.sync();
  } finally {
    await handle.close();
  }

  try {
    for (let version = 1; version <= 10_000; version += 1) {
      const suffix = version === 1 ? "" : `-v${version}`;
      const candidate = join(outputDir, `${baseName}${suffix}.${extension}`);
      try {
        await link(tempPath, candidate);
        return candidate;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
    throw new ImageToolError("OUTPUT_VERSION_EXHAUSTED", "无法分配安全的版本化输出文件名。", "file-write");
  } catch (error) {
    if (error instanceof ImageToolError) throw error;
    throw new ImageToolError("OUTPUT_WRITE_FAILED", "图片写入或原子重命名失败。", "file-write", false, "检查 output/imagegen 的写入权限和磁盘空间。");
  } finally {
    await unlink(tempPath).catch(() => undefined);
  }
}

async function validateGeneratedImage(
  buffer: Buffer,
  request: NormalizedImageRequest,
  metadata: sharp.Metadata,
): Promise<ImageValidation> {
  const warnings: string[] = [];
  let chromaMatch: boolean | null = null;
  let transparentCornerMatch: boolean | null = null;
  let foregroundCoverage: number | null = null;
  let estimatedRegions: number | null = null;

  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (request.requestedBackground === "chroma-key" && request.chromaKeyColor) {
    const key = parseHex(request.chromaKeyColor);
    const samplePoints = [
      [0, 0], [info.width - 1, 0], [0, info.height - 1], [info.width - 1, info.height - 1],
      [Math.floor(info.width / 2), 0], [Math.floor(info.width / 2), info.height - 1],
    ] as const;
    const matches = samplePoints.filter(([x, y]) => colorDistance(pixelAt(data, info.width, x, y), key) <= 24).length;
    chromaMatch = matches >= 5;
    if (!chromaMatch) warnings.push("图片边缘没有稳定匹配请求的色键颜色。");

    let foregroundPixels = 0;
    for (let offset = 0; offset < data.length; offset += 4) {
      const pixel = [data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0, data[offset + 3] ?? 0];
      if ((pixel[3] ?? 0) > 16 && colorDistance(pixel, key) > 42) foregroundPixels += 1;
    }
    foregroundCoverage = Number((foregroundPixels / (info.width * info.height)).toFixed(4));
    if (foregroundCoverage < 0.01 || foregroundCoverage > 0.9) {
      warnings.push(`主体占比 ${foregroundCoverage} 不合理，可能为空图或色键背景不干净。`);
    }

    if (request.raw.task_type === "pet-row") {
      estimatedRegions = estimateForegroundRegions(data, info.width, info.height, key);
      if (estimatedRegions !== request.raw.expected_frame_count) {
        warnings.push(`估算到 ${estimatedRegions} 个分离姿势区域，期望 ${request.raw.expected_frame_count}；需要人工视觉确认。`);
      }
    }
  }
  if (request.requestedBackground === "transparent") {
    const cornerAlpha = [
      pixelAt(data, info.width, 0, 0)[3] ?? 255,
      pixelAt(data, info.width, info.width - 1, 0)[3] ?? 255,
      pixelAt(data, info.width, 0, info.height - 1)[3] ?? 255,
      pixelAt(data, info.width, info.width - 1, info.height - 1)[3] ?? 255,
    ];
    transparentCornerMatch = Boolean(metadata.hasAlpha) && cornerAlpha.filter((alpha) => alpha <= 16).length >= 3;
    if (!transparentCornerMatch) warnings.push("请求原生透明背景，但图片透明角检查未通过。");
  }
  if (request.size !== "auto") {
    const [expectedWidth, expectedHeight] = request.size.split("x").map(Number);
    if (metadata.width !== expectedWidth || metadata.height !== expectedHeight) {
      warnings.push(`实际尺寸 ${metadata.width}x${metadata.height} 与请求尺寸 ${request.size} 不一致。`);
    }
  }
  if (request.raw.task_type === "pet-row" && metadata.width <= metadata.height) {
    warnings.push("pet-row 输出不是横向长图。");
  }

  return {
    status: warnings.length === 0 ? "passed" : "failed",
    decodable: true,
    chroma_key_border_match: chromaMatch,
    transparent_corner_match: transparentCornerMatch,
    foreground_coverage: foregroundCoverage,
    estimated_frame_regions: estimatedRegions,
    warnings,
  };
}

function estimateForegroundRegions(data: Buffer, width: number, height: number, key: readonly number[]): number {
  const active = new Array<boolean>(width).fill(false);
  for (let x = 0; x < width; x += 1) {
    let foreground = 0;
    for (let y = 0; y < height; y += Math.max(1, Math.floor(height / 180))) {
      const pixel = pixelAt(data, width, x, y);
      if ((pixel[3] ?? 0) > 16 && colorDistance(pixel, key) > 42) foreground += 1;
    }
    active[x] = foreground >= 2;
  }
  const minWidth = Math.max(3, Math.floor(width * 0.01));
  let count = 0;
  let run = 0;
  for (const value of [...active, false]) {
    if (value) run += 1;
    else {
      if (run >= minWidth) count += 1;
      run = 0;
    }
  }
  return count;
}

function pixelAt(data: Buffer, width: number, x: number, y: number): readonly number[] {
  const offset = (y * width + x) * 4;
  return [data[offset] ?? 0, data[offset + 1] ?? 0, data[offset + 2] ?? 0, data[offset + 3] ?? 0];
}

function colorDistance(a: readonly number[], b: readonly number[]): number {
  return Math.sqrt(((a[0] ?? 0) - (b[0] ?? 0)) ** 2 + ((a[1] ?? 0) - (b[1] ?? 0)) ** 2 + ((a[2] ?? 0) - (b[2] ?? 0)) ** 2);
}

function parseHex(hex: string): readonly number[] {
  return [Number.parseInt(hex.slice(1, 3), 16), Number.parseInt(hex.slice(3, 5), 16), Number.parseInt(hex.slice(5, 7), 16)];
}

function normalizeSharpFormat(format: string): "png" | "webp" | "jpeg" {
  if (format === "jpg") return "jpeg";
  if (format === "png" || format === "webp" || format === "jpeg") return format;
  throw new ImageToolError("IMAGE_FORMAT_INVALID", `提供商返回了不允许的图片格式：${format}`, "output-validation");
}

function mimeForFormat(format: string): string {
  return format === "jpeg" ? "image/jpeg" : `image/${format}`;
}

function isStrictBase64(value: string): boolean {
  if (!value || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return false;
  try {
    return Buffer.from(value, "base64").toString("base64") === value;
  } catch {
    return false;
  }
}
