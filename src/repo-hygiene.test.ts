import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

// Uses `git check-ignore`, so this checks what git will really do,
// not our reading of .gitignore.
function isIgnored(path: string): boolean {
  try {
    execFileSync("git", ["check-ignore", "--quiet", "--no-index", path], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe(".gitignore", () => {
  it.each([".env", ".env.local", ".env.production", ".env.test.local", ".env.demo", "supabase/.temp/x"])(
    "ignores %s",
    (path) => expect(isIgnored(path)).toBe(true),
  );

  it("keeps .env.example tracked", () => {
    expect(isIgnored(".env.example")).toBe(false);
  });
});
