import { describe, expect, it } from "vitest";
import { parseCurlResponseHeaders, resolveHttpTransport } from "../src/transports/curl-fetch.js";

describe("curl fetch transport", () => {
  it("uses curl automatically only for administrator-configured compatible endpoints", () => {
    expect(resolveHttpTransport("auto", "https://api.openai.com/v1")).toBe("fetch");
    expect(resolveHttpTransport("auto", "https://gateway.example/v1")).toBe("curl");
    expect(resolveHttpTransport("fetch", "https://gateway.example/v1")).toBe("fetch");
  });

  it("uses the final header block after redirects", () => {
    const headers = parseCurlResponseHeaders(
      "HTTP/1.1 302 Found\r\nlocation: /v1\r\n\r\nHTTP/2 200\r\nx-request-id: req-123\r\ncontent-type: application/json\r\n\r\n",
    );
    expect(headers.get("x-request-id")).toBe("req-123");
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("location")).toBeNull();
  });
});
