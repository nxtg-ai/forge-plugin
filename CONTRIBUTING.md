# Contributing to forge-plugin

Contributions welcome in three areas: plugin content (agents, skills, commands), MCP server fixes, and documentation. No build toolchain required for plugin content — all files are markdown loaded by Claude Code at runtime.

## Your First PR

1. **Set up.** Fork the repo and clone your fork, then install the test tooling:
   ```bash
   cd forge-plugin/plugins/nxtg-forge/servers/governance-mcp
   npm install
   ```
2. **Pick an issue.** Start with a [good first issue](https://github.com/nxtg-ai/forge-plugin/labels/good%20first%20issue). Each one names the file to change, what done looks like, and the test that proves it. Comment on the issue to say you are taking it.
3. **Make the change** on a branch, with the test the issue asks for.
4. **Run the tests** from `plugins/nxtg-forge/servers/governance-mcp`: `npm run test:ci`.
5. **Commit with a sign-off:** `git commit -s -m "fix(governance-mcp): ..."` (see [Developer Certificate of Origin](#developer-certificate-of-origin-dco)).
6. **Open the pull request** and fill in the template.

Stuck or unsure? Ask on the issue, or in [Discussions](https://github.com/nxtg-ai/forge-plugin/discussions).

## Developer Certificate of Origin (DCO)

Every commit must be signed off. `git commit -s` adds a line such as `Signed-off-by: Your Name <you@example.com>`, from your git name and email. By signing off you certify the [Developer Certificate of Origin](https://developercertificate.org): you wrote the change, or you have the right to submit it under the project's license. The human contributor certifies the DCO for the whole change, including any code an AI agent wrote.

The DCO check fails a pull request when a commit has no sign-off that matches its author email. To fix a branch, run `git commit --amend -s` for the last commit, or `git rebase --signoff main` for all of them, then `git push --force-with-lease`.

Contributions are submitted under the project's [MIT License](./LICENSE).

## AI-Assisted Contributions

**AI-assisted contributions are welcome.** Forge is built with AI agents, and you can use them too.
- A human opens the PR, signs off the commits, and answers the review. You own every line, whoever typed it.
- Say which tools or agents you used in the PR template. Maintainers add the `ai-assisted` label.
- The same tests, CI and review apply. Run the tests yourself before you open the PR.
- One focused change per PR. No bulk or unreviewed PRs: maintainers close PRs that look unread.
- Never paste secrets, tokens or private code into an agent.

## Project Structure

```
plugins/nxtg-forge/
├── .claude-plugin/plugin.json   # Manifest (name, version)
├── .mcp.json                    # MCP server registration
├── commands/                    # Slash commands (*.md)
├── agents/                      # Agent definitions (*.md)
├── skills/                      # Skills (*/SKILL.md)
├── hooks/scripts/               # Bash lifecycle hooks
└── servers/governance-mcp/      # Node.js MCP server
    ├── index.mjs                # Server entry point + MCP wiring
    ├── tools.mjs                # Tool implementations
    └── tests/                   # Vitest test suite
```

## Development Setup

```bash
git clone https://github.com/nxtg-ai/forge-plugin
cd forge-plugin/plugins/nxtg-forge/servers/governance-mcp
npm install
```

`npm install` installs the test tooling only (Vitest and the MCP SDK's client, both devDependencies); the server itself has no npm dependencies and needs Node.js 20 or newer. Plugin content (agents, skills, commands) needs no setup.

## Running Tests

Run these from `plugins/nxtg-forge/servers/governance-mcp`:

```bash
# What CI runs: Vitest, then the L1 and binding journeys
npm run test:ci

# Everything: also the L2 journey (needs the pinned `forge` binary on PATH)
# and the L3 journey (needs a forge-ui checkout with node_modules, in FORGE_UI_DIR or a sibling directory)
npm test
```

CI runs `npm run test:ci` only; L2 and L3 run locally. `vitest.config.mjs` sets `FORGE_TEST_MODE=1`, which keeps `index.mjs` from starting its stdio loop when a test imports it. Set it yourself if you import `index.mjs` outside Vitest.

## Plugin Content

### Adding a Command

Create `plugins/nxtg-forge/commands/your-command.md`:

```markdown
---
description: "Short description shown in /help"
disable-model-invocation: true
---
# Command Title
Instructions for Claude Code to execute...
```

Commands must have `disable-model-invocation: true` to prevent accidental auto-trigger.

### Adding an Agent

Create `plugins/nxtg-forge/agents/your-agent.md`:

```markdown
---
name: forge-your-agent
description: |
  Use this agent when [scenario].
  <example>
  user: "..."
  assistant: "..."
  </example>
model: sonnet
color: cyan
tools: Glob, Grep, Read, Write, Edit, Bash
---
# Agent system prompt content...
```

Valid colors: `purple`, `cyan`, `green`, `orange`, `blue`, `red`. Valid models: `sonnet`, `opus`, `haiku`. Leaf worker agents (no sub-agent spawning) must not include `Task` in `tools`.

### Adding a Skill

Create `plugins/nxtg-forge/skills/your-skill/SKILL.md`:

```markdown
---
name: Skill Name
description: Use when [scenario]...
---
# Skill content...
```

## MCP Server Development

The governance MCP server lives entirely in `servers/governance-mcp/`. Tool logic is in `tools.mjs`; MCP protocol wiring is in `index.mjs`.

To test a tool change locally:

```bash
# Start the server and send it one initialize request
printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}' | node index.mjs

# Run tests after any change to tools.mjs or index.mjs
npm run test:ci
```

Do not add new MCP tools that duplicate tools already exposed by the orchestrator MCP server (`forge_get_tasks`, `forge_create_task`, `forge_claim_task`, `forge_complete_task`, `forge_get_state`, `forge_get_plan`, `forge_capture_knowledge`, `forge_get_knowledge`, `forge_check_drift`, `forge_get_health`, `forge_get_events`, `forge_set_project`). The plugin MCP server owns governance/health tooling only.

## Pull Request Guidelines

### Conventional Commits

```
feat(agents): add forge-data-pipeline agent
fix(governance-mcp): handle empty npm audit output
docs: update CONTRIBUTING.md
chore(release): bump to v3.5.0
```

Scopes: `governance-mcp`, `agents`, `commands`, `skills`, `hooks`.

### Version Bumps

- `feat(*)` → minor bump (3.4.x → 3.5.0)
- `fix(*)` → patch bump (3.4.7 → 3.4.8)

These version fields must agree on every release (`tests/version-surface.test.mjs` checks them):
- `.claude-plugin/plugin.json`
- `plugins/nxtg-forge/.claude-plugin/plugin.json`
- `plugins/nxtg-forge-orchestrator/.claude-plugin/plugin.json`
- both plugin entries in `.claude-plugin/marketplace.json`
- `plugins/nxtg-forge/servers/governance-mcp/package.json` and its `package-lock.json`

### Counts

Agents, commands, skills, hooks and tools are counted in one place, `.github/scripts/counts.mjs`. If your change adds or removes one, `python3 .github/scripts/check-description-counts.py` names every line that states the old number, and the right one. Do not commit a `counts.json`: maintainers write it from the tagged tree and attach it to the release:

```bash
dir=$(mktemp -d) && git archive vX.Y.Z | tar -x -C "$dir"
node "$dir/.github/scripts/counts.mjs" > "$dir/counts.json"
gh release create vX.Y.Z --verify-tag --notes-file notes.md "$dir/counts.json"
```

### Before Submitting

1. Every commit is signed off (`git commit -s`)
2. `npm run test:ci` passes
3. YAML frontmatter is present on any new agent/skill/command
4. No absolute paths in plugin content — use `${CLAUDE_PLUGIN_ROOT}` instead
5. No new blocking hook without review. The security guards, the enforced-task guard and gate, the required-output gate and the CEO-loop Stop hook block by design; every other hook is advisory
6. Version bumped in every version field above if the change is user-facing

## Code Style

No linter or formatter is enforced. For MCP server JavaScript, follow the existing ES module style in `tools.mjs` (named exports, async/await, no CommonJS). For markdown plugin files, follow the frontmatter conventions in CLAUDE.md.
