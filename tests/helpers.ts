import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

export async function makePng(path: string, options?: { width?: number; height?: number; background?: string }): Promise<Buffer> {
  const width = options?.width ?? 64;
  const height = options?.height ?? 64;
  const buffer = await sharp({
    create: { width, height, channels: 4, background: options?.background ?? "#00ff00" },
  }).png().toBuffer();
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, buffer);
  return buffer;
}

export async function makePetRowPng(frameCount = 6): Promise<Buffer> {
  const frameWidth = 80;
  const width = frameWidth * frameCount;
  const height = 96;
  const composites = Array.from({ length: frameCount }, (_, index) => ({
    input: Buffer.from(`<svg width="42" height="66"><rect x="2" y="2" width="38" height="62" rx="10" fill="#ff3366"/></svg>`),
    left: index * frameWidth + 19,
    top: 15,
  }));
  return sharp({ create: { width, height, channels: 4, background: "#00ff00" } })
    .composite(composites)
    .png()
    .toBuffer();
}
