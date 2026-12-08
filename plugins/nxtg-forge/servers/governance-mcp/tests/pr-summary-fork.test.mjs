// The PR Summary step in .github/workflows/pr-protection.yml must pass on a fork PR. A fork's
// GITHUB_TOKEN is read-only, so posting a comment fails with "Resource not accessible by
// integration" and turned the check red on every outside contribution (#157). Since #158, a fork PR
// gets the table in the run summary instead; a PR from a branch in this repository still comments.
//
// This runs the step's real script, cut from the workflow file, with fake github, context and core
// (the same approach as forge-ui src/test/quality/pr-summary-fork.test.ts, forge-ui #131).

import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const WORKFLOW = resolve(here, "../../../../../.github/workflows/pr-protection.yml");

function stepScript() {
  const yml = readFileSync(WORKFLOW, "utf-8");
  const job = yml.slice(yml.indexOf("\n  summary:"));
  const start = job.indexOf("script: |");
  expect(start).toBeGreaterThan(0);
  const body = [];
  for (const line of job.slice(start).split("\n").slice(1)) {
    if (line.trim() !== "" && !line.startsWith("            ")) break;
    body.push(line.slice(12));
  }
  // Actions fills in the expression before the script runs.
  const needs = JSON.stringify({
    "security-scan": { result: "success" }, "quality-gate": { result: "success" }, "dependency-audit": { result: "success" },
  });
  const script = body.join("\n").replace(/\$\{\{\s*toJSON\(needs\)\s*\}\}/g, needs);
  expect(script).not.toMatch(/\$\{\{/);
  return script;
}

async function run(headFullName, existing = []) {
  const issues = {
    listComments: vi.fn().mockResolvedValue({ data: existing }),
    createComment: vi.fn().mockResolvedValue({}),
    updateComment: vi.fn().mockResolvedValue({}),
  };
  const summary = { addRaw: vi.fn(), write: vi.fn().mockResolvedValue(undefined) };
  summary.addRaw.mockReturnValue(summary);
  const core = { summary, info: vi.fn() };
  const context = {
    repo: { owner: "nxtg-ai", repo: "forge-plugin" },
    issue: { number: 7 },
    payload: { pull_request: { head: { repo: { full_name: headFullName } } } },
  };
  const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor;
  await new AsyncFunction("github", "context", "core", stepScript())({ rest: { issues } }, context, core);
  return { issues, summary };
}

describe("PR Summary on fork PRs", () => {
  it("writes the table to the run summary and calls no comment API for a fork", async () => {
    const r = await run("contributor/forge-plugin");
    expect(r.summary.addRaw).toHaveBeenCalledWith(expect.stringContaining("## PR Protection Summary"));
    expect(r.summary.write).toHaveBeenCalledTimes(1);
    expect(r.issues.listComments).not.toHaveBeenCalled();
    expect(r.issues.createComment).not.toHaveBeenCalled();
    expect(r.issues.updateComment).not.toHaveBeenCalled();
  });

  it("comments on a PR from a branch in this repository", async () => {
    const r = await run("nxtg-ai/forge-plugin");
    expect(r.issues.createComment).toHaveBeenCalledWith(
      expect.objectContaining({ owner: "nxtg-ai", repo: "forge-plugin", issue_number: 7, body: expect.stringContaining("| Quality Gate | :white_check_mark: success |") }),
    );
    expect(r.summary.write).not.toHaveBeenCalled();
  });

  it("updates its earlier comment instead of adding a second one", async () => {
    const r = await run("nxtg-ai/forge-plugin", [{ id: 42, body: "## PR Protection Summary\nold" }]);
    expect(r.issues.updateComment).toHaveBeenCalledWith(expect.objectContaining({ comment_id: 42 }));
    expect(r.issues.createComment).not.toHaveBeenCalled();
  });
});
