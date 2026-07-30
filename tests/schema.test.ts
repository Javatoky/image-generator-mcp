import { describe, expect, it } from "vitest";
import { parseImageRequest } from "../src/schema.js";
import { validateOutputName } from "../src/security.js";

describe("request schema and output names", () => {
  it("applies safe defaults", () => {
    const request = parseImageRequest({ prompt: "test" });
    expect(request).toMatchObject({ provider: "openai", n: 1, task_type: "general", output_format: "png" });
  });

  it("rejects invalid values with Chinese errors", () => {
    expect(() => parseImageRequest({ prompt: "", n: 99 })).toThrow(/参数校验失败/);
  });

  it.each(["../escape", "/tmp/file", ".hidden", "a/b", "a\\b", "CON"])("rejects unsafe output name %s", (name) => {
    expect(() => validateOutputName(name)).toThrow();
  });

  it("normalizes an allowed output extension", () => {
    expect(validateOutputName("beagle-idle.png")).toBe("beagle-idle");
  });
});
