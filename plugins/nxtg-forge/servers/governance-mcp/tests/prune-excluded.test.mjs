// An excluded directory (target/, node_modules/, ...) is pruned: find never enters it (DIRECTIVE-NXTG-20261201-05).
// With `-not -path` alone, find walked every file under target/ and only filtered what it printed; on a large Rust
// or Node project each find took over 15 s, so forge_get_governance_health never answered.
// The fixture makes walking observable without timing: a directory under target/ that cannot be read. A find
// that enters target/ hits "Permission denied" and exits non-zero, so the pipefail line count comes back null.

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCodeMetrics, PRUNE_EXCLUDED } from "../tools.mjs";

const isRoot = typeof process.getuid === "function" && process.getuid() === 0; // root reads a mode-000 directory

let fixture;
let locked;

beforeAll(() => {
  fixture = mkdtempSync(join(tmpdir(), "forge-prune-"));
  writeFileSync(join(fixture, "package.json"), JSON.stringify({ name: "prune-fixture", version: "0.0.1" }));
  mkdirSync(join(fixture, "src"));
  writeFileSync(join(fixture, "src", "a.js"), "export const a = 1;\nexport const b = 2;\n");
  writeFileSync(join(fixture, "src", "a.test.js"), 'it("a", () => {});\n');
  for (const dir of ["target", "node_modules"]) {
    locked = join(fixture, dir, "deep", "locked");
    mkdirSync(locked, { recursive: true });
    writeFileSync(join(fixture, dir, "deep", "built.js"), "export const x = 1;\n".repeat(400));
    chmodSync(locked, 0o000);
  }
});

afterAll(() => {
  if (!fixture) return;
  for (const dir of ["target", "node_modules"]) {
    try { chmodSync(join(fixture, dir, "deep", "locked"), 0o755); } catch {}
  }
  rmSync(fixture, { recursive: true, force: true });
});

describe("getCodeMetrics prunes excluded directories", () => {
  it("the prune expression names every excluded directory and prunes it", () => {
    expect(PRUNE_EXCLUDED).toMatch(/-type d .* -prune \\\) -o$/);
    for (const d of ["target", "node_modules", ".git", "dist-ui", ".nxtg-forge"]) expect(PRUNE_EXCLUDED).toContain(`-name "${d}"`);
  });

  it.skipIf(isRoot)("never enters target/ or node_modules/: every count is measured", () => {
    const m = getCodeMetrics(fixture);
    expect(m.notMeasured).toEqual({});
    expect(m.sourceFiles).toBe(1);
    expect(m.testFiles).toBe(1);
    expect(m.testCaseCount).toBe(1);
    expect(m.totalLines).toBe(3);
    expect(m.largeFiles.some((l) => l.includes("built.js"))).toBe(false);
  });
});
