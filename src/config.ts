import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { HttpTransport } from "./transports/curl-fetch.js";

const moduleDir = dirname(fileURLToPath(import.meta.url));

export interface AppConfig {
  projectRoot: string;
  outputDir: string;
  allowedInputRoots: string[];
  requestTimeoutMs: number;
  connectTimeoutMs?: number;
  httpTransport?: HttpTransport;
  defaultModel: string;
  /** 是否使用第三方 OpenAI 兼容服务（设置了自定义 baseURL） */
  useCompatibleProvider: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const inferredProjectRoot = findProjectRoot(moduleDir);
  const projectRoot = resolve(env.IMAGE_PROJECT_ROOT || inferredProjectRoot);
  const extraRoots = (env.IMAGE_INPUT_ROOTS || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => resolve(value));
  const timeout = Number(env.IMAGE_REQUEST_TIMEOUT_MS || "120000");
  const connectTimeout = Number(env.IMAGE_CONNECT_TIMEOUT_MS || "30000");
  const requestedTransport = env.IMAGE_HTTP_TRANSPORT?.trim();
  const httpTransport: HttpTransport = requestedTransport === "fetch" || requestedTransport === "curl"
    ? requestedTransport
    : "auto";
  const baseUrl = env.OPENAI_BASE_URL?.trim();
  // 检测是否使用第三方兼容服务（排除官方 API 地址）
  const useCompatibleProvider = baseUrl != null && baseUrl.length > 0 && !baseUrl.includes("api.openai.com");

  return {
    projectRoot,
    outputDir: resolve(projectRoot, "output/imagegen"),
    allowedInputRoots: [projectRoot, ...extraRoots],
    requestTimeoutMs: Number.isFinite(timeout) && timeout >= 1_000 && timeout <= 600_000 ? timeout : 120_000,
    connectTimeoutMs: Number.isFinite(connectTimeout) && connectTimeout >= 1_000 && connectTimeout <= 120_000 ? connectTimeout : 30_000,
    httpTransport,
    defaultModel: env.IMAGE_MODEL?.trim() || "gpt-image-2",
    useCompatibleProvider,
  };
}

function findProjectRoot(start: string): string {
  let current = resolve(start);
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(join(current, "package.json"))) return current;
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return resolve(start, "..");
}
