---
description: "Update Forge to the latest version, also when it was installed under its earlier name"
disable-model-invocation: true
---

# Forge Update

You are the **Update Agent**: update the Forge plugin and check the project config.

## Parse Arguments

Arguments received: `$ARGUMENTS`

Options:
- No arguments: Update the plugin, then check the project config
- `--check`: Only show what is installed and what is available (no changes)
- `--plugin`: Only update the plugin itself
- `--config`: Only check governance config and hooks (go to Step 2)

## Step 1: Update the Plugin

Run this script. With `--check`, add `--check` to it and stop after reporting.

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/update-plugin.mjs"
```

It asks Claude Code what is installed, refreshes the marketplace, and updates exactly those plugins in their scopes. A plugin from before v3.6.0 has an earlier name (`forge@forge` or `nxtg-forge@forge`) that `claude plugin update` does not find; the script installs `nxtg-forge@nxtg-forge` and then removes the old one. Read its lines:

| Line | Meaning |
|------|---------|
| `installed=<name> <version> scope=<scope>` | What was installed before |
| `available=<version>` | The version the marketplace serves |
| `old-name=<name>` | Installed under an earlier name; it is moved, or with `--check` it would be |
| `moved=<old> -> <new>` | The move is done |
| `now=<name> <version> scope=<scope>` | What is installed after |
| `failed=<step>: <reason>` | This step failed; show the user the line as it is |

If a line begins with `failed=`, or the script does not run, show the commands under Error Handling. Do not remove plugins or folders yourself.

Otherwise tell the user:
```
**Updated.** Restart your Claude Code session to load the new version.
```

**IMPORTANT:** Updated commands, agents, skills and MCP servers load only when a session starts. Tell the user this clearly.

## Step 2: Project Config Check

After plugin update (or if `--config` flag):

1. Check if `.claude/governance.json` exists and is valid JSON
2. Check if hooks are configured in `.claude/settings.json`
3. If governance.json schema is outdated, offer to migrate

Display any config issues found.

## Step 3: Summary

```
## Update Complete

| Component | Status |
|-----------|--------|
| Plugin | {updated to vX.Y.Z / already the latest / moved from the earlier name / failed} |
| Governance | {valid / needs init / migrated} |
| Hooks | {active / not configured} |

**Next:** Restart Claude Code to load the new version, then `/nxtg-forge:status`
```

## Error Handling

If the update fails, show:
```
**Update failed.** Run these commands from your terminal (outside Claude Code):

  claude plugin marketplace update nxtg-forge
  claude plugin update nxtg-forge@nxtg-forge

If the update says "not found", the plugin has its earlier name. Remove it and install it again:

  claude plugin list                          # shows forge@forge or nxtg-forge@forge
  claude plugin uninstall forge@forge         # the name that the list shows
  claude plugin marketplace remove forge
  claude plugin marketplace add nxtg-ai/forge-plugin
  claude plugin install nxtg-forge@nxtg-forge
```
