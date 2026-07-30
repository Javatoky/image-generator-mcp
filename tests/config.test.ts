import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("configuration", () => {
  it("resolves the package root in source and compiled layouts", () => {
    const config = loadConfig({});
    expect(config.projectRoot).toMatch(/image-generator-mcp$/);
    expect(config.outputDir).toMatch(/image-generator-mcp\/output\/imagegen$/);
  });

  it("does not expose an API key setting in the config object", () => {
    const config = loadConfig({ OPENAI_API_KEY: "should-not-be-copied" });
    expect(config).not.toHaveProperty("apiKey");
  });

  it("validates transport and connection timeout settings", () => {
    expect(loadConfig({ IMAGE_HTTP_TRANSPORT: "curl", IMAGE_CONNECT_TIMEOUT_MS: "45000" }))
      .toMatchObject({ httpTransport: "curl", connectTimeoutMs: 45_000 });
    expect(loadConfig({ IMAGE_HTTP_TRANSPORT: "invalid", IMAGE_CONNECT_TIMEOUT_MS: "999999" }))
      .toMatchObject({ httpTransport: "auto", connectTimeoutMs: 30_000 });
  });
});
