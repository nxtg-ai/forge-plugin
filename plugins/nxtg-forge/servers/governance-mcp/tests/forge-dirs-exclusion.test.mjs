// Forge's own folders (.nxtg-forge, .claude, .forge) are not project code: files under them
// must not count in sourceFiles, testFiles, totalLines or largeFiles.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCodeMetrics } from "../tools.mjs";

const lines = (n) => Array.from({ length: n }, (_, i) => `export const v${i} = ${i};`).join("\n") + "\n";

let fixture;

beforeAll(() => {
  fixture = mkdtempSync(join(tmpdir(), "forge-dirs-"));
  writeFileSync(join(fixture, "package.json"), JSON.stringify({ name: "forge-dirs-fixture", version: "0.0.1" }, null, 2));
  mkdirSync(join(fixture, "src"));
  writeFileSync(join(fixture, "src", "a.js"), lines(10));
  for (const dir of [".nxtg-forge", ".claude", ".forge"]) {
    mkdirSync(join(fixture, dir));
  }
  writeFileSync(join(fixture, ".nxtg-forge", "vendored.js"), lines(50));
  writeFileSync(join(fixture, ".nxtg-forge", "vendored.test.js"), `it("vendored", () => {});\n`);
  writeFileSync(join(fixture, ".claude", "hook.js"), lines(50));
  writeFileSync(join(fixture, ".forge", "state.js"), lines(50));
});

afterAll(() => { if (fixture) rmSync(fixture, { recursive: true, force: true }); });

describe("getCodeMetrics ignores Forge's own folders", () => {
  it("largeFiles lists ./src/a.js and nothing under .nxtg-forge, .claude or .forge", () => {
    const { largeFiles } = getCodeMetrics(fixture);
    expect(largeFiles.some((l) => l.endsWith(" ./src/a.js"))).toBe(true);
    expect(largeFiles.some((l) => l.includes("./.nxtg-forge/vendored.js"))).toBe(false);
    expect(largeFiles.some((l) => l.includes("./.claude/"))).toBe(false);
    expect(largeFiles.some((l) => l.includes("./.forge/"))).toBe(false);
  });

  it("sourceFiles, testFiles and totalLines count only files outside those folders", () => {
    const m = getCodeMetrics(fixture);
    expect(m.sourceFiles).toBe(1);
    expect(m.testFiles).toBe(0);
    expect(m.totalLines).toBe(10);
  });

  it("testCaseCount does not count test declarations under those folders", () => {
    expect(getCodeMetrics(fixture).testCaseCount).toBe(0);
  });

  it("a manifest inside .nxtg-forge does not become the measured project root", () => {
    const bare = mkdtempSync(join(tmpdir(), "forge-dirs-bare-"));
    try {
      mkdirSync(join(bare, ".nxtg-forge"));
      writeFileSync(join(bare, ".nxtg-forge", "package.json"), JSON.stringify({ name: "forge-copy" }));
      writeFileSync(join(bare, ".nxtg-forge", "index.ts"), lines(50));
      writeFileSync(join(bare, "main.ts"), lines(10));
      const m = getCodeMetrics(bare);
      // Without a manifest of its own the project's language is unknown. With the copy as root this would be "node".
      expect(m.projectType).toBe("unknown");
      expect(m.sourceFiles).toBe(null);
      expect(m.largeFiles.map((l) => l.replace(/^\d+ /, ""))).toEqual(["./main.ts"]);
      expect(m.largeFiles.some((l) => l.includes(".nxtg-forge"))).toBe(false);
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });
});
