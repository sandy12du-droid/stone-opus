import { describe, expect, test } from "bun:test";
import { sanitizeRedirect } from "../src/lib/permissions";

describe("sign-in redirect safety", () => {
  test("keeps a same-app destination and its query string", () => {
    expect(sanitizeRedirect("/kenya/reconciliation?statement=current")).toBe("/kenya/reconciliation?statement=current");
  });
  test("rejects external and backslash-normalized destinations", () => {
    for (const value of ["https://example.com", "//example.com", "/\\example.com", "/%5C%5Cexample.com"]) {
      expect(sanitizeRedirect(value)).toBeUndefined();
    }
  });
});
