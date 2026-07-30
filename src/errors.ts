export class ImageToolError extends Error {
  readonly code: string;
  readonly phase: string;
  readonly retryable: boolean;
  readonly suggestion: string | undefined;

  constructor(code: string, message: string, phase: string, retryable = false, suggestion?: string) {
    super(message);
    this.name = "ImageToolError";
    this.code = code;
    this.phase = phase;
    this.retryable = retryable;
    this.suggestion = suggestion;
  }
}

export function toImageToolError(error: unknown, phase: string): ImageToolError {
  if (error instanceof ImageToolError) return error;
  const message = error instanceof Error ? error.message : "未知错误";
  return new ImageToolError("INTERNAL_ERROR", `图像生成失败：${message}`, phase, false, "查看服务日志中的脱敏错误并重试。");
}

export function failureFromError(error: unknown, phase = "unknown") {
  const normalized = toImageToolError(error, phase);
  return {
    ok: false as const,
    error: {
      code: normalized.code,
      message: normalized.message,
      phase: normalized.phase,
      retryable: normalized.retryable,
      ...(normalized.suggestion ? { suggestion: normalized.suggestion } : {}),
    },
  };
}
