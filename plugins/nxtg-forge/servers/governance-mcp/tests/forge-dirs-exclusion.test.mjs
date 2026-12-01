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
  writeFileSync(join(fixture, ".nxtg-forge", "vendored.test.js"), lines(5));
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
});
