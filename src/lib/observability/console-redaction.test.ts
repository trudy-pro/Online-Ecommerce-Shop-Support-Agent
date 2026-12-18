import { describe, expect, it, vi } from "vitest";
import { installConsoleRedaction, redactArg } from "./console-redaction";

function fakeConsole() {
  const printed: unknown[][] = [];
  const record = (...args: unknown[]) => void printed.push(args);
  const target = { log: record, info: record, warn: record, error: record, debug: record, trace: record };
  return { target: target as unknown as Console, printed };
}

describe("installConsoleRedaction", () => {
  it("redacts what Next.js prints for an unhandled error", () => {
    const { target, printed } = fakeConsole();
    installConsoleRedaction(target);
    const error = new Error('temp check for "made.up@example.com"');
    target.error(" ⨯", error);

    const text = printed.flat().join(" ");
    expect(text).not.toContain("made.up@example.com");
    expect(text).toContain('Error: temp check for "[redacted]"');
    expect(text).toMatch(/\n\s+at /); // stack frames are kept
  });

  it.each(["log", "info", "warn", "error", "debug", "trace"] as const)("covers console.%s", (method) => {
    const { target, printed } = fakeConsole();
    installConsoleRedaction(target);
    target[method]("user jane@example.com asked");
    expect(printed[0]).toEqual(["user [email] asked"]);
  });

  it("leaves harmless output alone", () => {
    const { target, printed } = fakeConsole();
    installConsoleRedaction(target);
    target.log("▲ Next.js ready on port", 3000);
    expect(printed[0]).toEqual(["▲ Next.js ready on port", 3000]);
  });
});

describe("redactArg", () => {
  it("redacts objects through their JSON form", () => {
    expect(redactArg({ email: "jane@example.com" })).not.toContain("jane@example.com");
  });

  it("never prints an object it can't serialize", () => {
    const circular: Record<string, unknown> = { secret: "jane@example.com" };
    circular.self = circular;
    expect(redactArg(circular)).toBe("[unprintable object]");
  });

  it("passes numbers, booleans and null through", () => {
    expect([redactArg(1), redactArg(true), redactArg(null)]).toEqual([1, true, null]);
  });

  it("does not touch the real console when given another target", () => {
    const spy = vi.spyOn(console, "log");
    installConsoleRedaction(fakeConsole().target);
    console.log("jane@example.com");
    expect(spy).toHaveBeenCalledWith("jane@example.com");
  });
});
