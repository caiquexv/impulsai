import { expect } from "vitest";

// Assert the real production JSON transport while preserving metadata assertions.
export function jsonLog(event: string, expected: unknown) {
  const matcher = expected && typeof expected === "object" && "asymmetricMatch" in expected
    ? expected as { asymmetricMatch(value: unknown): boolean }
    : expect.objectContaining(expected as Record<string, unknown>);
  return {
    asymmetricMatch(value: unknown) {
      if (typeof value !== "string") return false;
      try {
        const { event: actual, ...metadata } = JSON.parse(value);
        return actual === event && matcher.asymmetricMatch(metadata);
      } catch { return false; }
    },
    toString: () => `JSON event ${event}`,
  };
}
