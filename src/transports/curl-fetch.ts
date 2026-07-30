import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

export type HttpTransport = "auto" | "fetch" | "curl";

interface CurlFetchOptions {
  connectTimeoutMs: number;
  requestTimeoutMs: number;
  curlPath?: string;
}

const MAX_RESPONSE_BYTES = 128 * 1024 * 1024;

export function resolveHttpTransport(mode: HttpTransport, baseURL?: string): Exclude<HttpTransport, "auto"> {
  if (mode !== "auto") return mode;
  if (!baseURL) return "fetch";
  try {
    return new URL(baseURL).hostname === "api.openai.com" ? "fetch" : "curl";
  } catch {
    return "fetch";
  }
}

export function createCurlFetch(options: CurlFetchOptions): typeof fetch {
  const curlPath = options.curlPath ?? (process.platform === "win32" ? "curl.exe" : "/usr/bin/curl");

  const curlFetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, name) => headers.set(name, value));
    const body = await requestBodyToBuffer(init?.body ?? (input instanceof Request ? input.body : null));
    const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
    const marker = `__IMAGE_MCP_STATUS_${randomUUID()}__`;
    const args = [
      "--silent",
      "--show-error",
      "--location",
      "--connect-timeout",
      seconds(options.connectTimeoutMs),
      "--max-time",
      seconds(options.requestTimeoutMs),
      "--request",
      method,
      "--config",
      process.platform === "win32" ? "-" : "/dev/fd/3",
      ...(process.platform === "win32" ? [] : ["--dump-header", "/dev/fd/4"]),
      ...(body ? ["--data-binary", "@-"] : []),
      "--write-out",
      `${marker}%{http_code}`,
      url,
    ];

    return runCurl({ curlPath, args, headers, body, signal, marker });
  };

  return curlFetch as typeof fetch;
}

interface CurlRunOptions {
  curlPath: string;
  args: string[];
  headers: Headers;
  body: Buffer | null;
  signal: AbortSignal | null | undefined;
  marker: string;
}

async function runCurl(options: CurlRunOptions): Promise<Response> {
  return new Promise((resolve, reject) => {
    const useExtraPipes = process.platform !== "win32";
    const child = spawn(options.curlPath, options.args, {
      stdio: useExtraPipes ? ["pipe", "pipe", "pipe", "pipe", "pipe"] : ["pipe", "pipe", "pipe"],
    });
    const output: Buffer[] = [];
    const errorOutput: Buffer[] = [];
    const rawHeaders: Buffer[] = [];
    let outputBytes = 0;
    let settled = false;

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      if (options.signal) options.signal.removeEventListener("abort", abort);
      callback();
    };
    const abort = () => child.kill("SIGTERM");

    child.stdout.on("data", (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > MAX_RESPONSE_BYTES) {
        child.kill("SIGTERM");
        finish(() => reject(new CurlTransportError("CURL_RESPONSE_TOO_LARGE", "curl 响应超过 128 MiB 上限。")));
        return;
      }
      output.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      if (Buffer.concat(errorOutput).length < 8_192) errorOutput.push(chunk);
    });
    const headerPipe = useExtraPipes ? child.stdio[4] : undefined;
    headerPipe?.on("data", (chunk: Buffer) => rawHeaders.push(chunk));
    child.once("error", (error) => finish(() => reject(new CurlTransportError("CURL_START_FAILED", error.message))));
    child.once("close", (code) => finish(() => {
      if (code !== 0) {
        const detail = Buffer.concat(errorOutput).toString("utf8").trim().slice(0, 240);
        reject(new CurlTransportError(`CURL_${code ?? "UNKNOWN"}`, detail || "curl 请求失败。"));
        return;
      }
      try {
        const combined = Buffer.concat(output);
        const marker = Buffer.from(options.marker);
        const markerIndex = combined.lastIndexOf(marker);
        if (markerIndex < 0) throw new CurlTransportError("CURL_STATUS_MISSING", "curl 未返回 HTTP 状态码。");
        const status = Number(combined.subarray(markerIndex + marker.length).toString("ascii"));
        if (!Number.isInteger(status) || status < 100 || status > 599) {
          throw new CurlTransportError("CURL_STATUS_INVALID", "curl 返回了无效的 HTTP 状态码。");
        }
        resolve(new Response(combined.subarray(0, markerIndex), {
          status,
          headers: parseCurlResponseHeaders(Buffer.concat(rawHeaders).toString("latin1")),
        }));
      } catch (error) {
        reject(error);
      }
    }));

    if (options.signal) {
      if (options.signal.aborted) abort();
      else options.signal.addEventListener("abort", abort, { once: true });
    }

    if (useExtraPipes) {
      const configPipe = child.stdio[3];
      (configPipe as NodeJS.WritableStream | null)?.end(curlHeaderConfig(options.headers));
    } else {
      // Windows curl reads the config from stdin, so this transport currently supports bodyless requests there.
      if (options.body) {
        child.kill("SIGTERM");
        finish(() => reject(new CurlTransportError("CURL_WINDOWS_BODY_UNSUPPORTED", "Windows curl transport 暂不支持请求体。")));
        return;
      }
      child.stdin.write(curlHeaderConfig(options.headers));
    }
    if (options.body) child.stdin.end(options.body);
    else child.stdin.end();
  });
}

export function parseCurlResponseHeaders(raw: string): Headers {
  const blocks = raw.split(/\r?\n\r?\n/).filter((block) => /^HTTP\/\S+\s+\d{3}/.test(block));
  const finalBlock = blocks.at(-1) ?? "";
  const headers = new Headers();
  for (const line of finalBlock.split(/\r?\n/).slice(1)) {
    const separator = line.indexOf(":");
    if (separator > 0) headers.append(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return headers;
}

function curlHeaderConfig(headers: Headers): string {
  return [...headers].map(([name, value]) => `header = ${JSON.stringify(`${name}: ${value}`)}\n`).join("");
}

async function requestBodyToBuffer(body: unknown): Promise<Buffer | null> {
  if (body == null) return null;
  if (typeof body === "string") return Buffer.from(body);
  if (body instanceof ArrayBuffer) return Buffer.from(body);
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength);
  if (body instanceof Blob) return Buffer.from(await body.arrayBuffer());
  if (body instanceof URLSearchParams) return Buffer.from(body.toString());
  if (body instanceof ReadableStream) {
    const reader = body.getReader();
    const chunks: Buffer[] = [];
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(Buffer.from(value));
      }
    } finally {
      reader.releaseLock();
    }
    return Buffer.concat(chunks);
  }
  if (typeof (body as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === "function") {
    const chunks: Buffer[] = [];
    for await (const chunk of body as AsyncIterable<Uint8Array>) chunks.push(Buffer.from(chunk));
    return Buffer.concat(chunks);
  }
  throw new TypeError("curl transport 不支持当前请求体类型。");
}

function seconds(milliseconds: number): string {
  return String(Math.max(1, Math.ceil(milliseconds / 1_000)));
}

class CurlTransportError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "CurlTransportError";
    this.code = code;
  }
}
