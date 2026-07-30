#!/usr/bin/env node
import { runStdioServer } from "./server.js";

runStdioServer().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "unknown startup error";
  process.stderr.write(`image-generator MCP startup failed: ${message.replace(/sk-[A-Za-z0-9_-]+/g, "[REDACTED]")}\n`);
  process.exitCode = 1;
});
