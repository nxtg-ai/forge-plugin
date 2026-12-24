# /nxtg-forge:update

> Update the Forge plugin to the latest version, also when it was installed under its earlier name.

| | |
|---|---|
| **Level** | L1 Vibe Coder |
| **Category** | Setup & Maintenance |
| **Syntax** | `/nxtg-forge:update [--check] [--plugin] [--config]` |

---

## What It Does

`/nxtg-forge:update` asks Claude Code which Forge plugins are installed, refreshes the marketplace, and updates exactly those, each in its own scope. A plugin from before v3.6.0 has an earlier name (`forge@forge` or `nxtg-forge@forge`) that `claude plugin update` does not find. The command installs `nxtg-forge@nxtg-forge` for it first and removes the old one only after that has worked.

After the plugin update, the command also checks your project configuration: verifying `governance.json` is valid, checking if the schema needs migration, and confirming hooks are configured. This ensures that both the plugin and your project config are current.

The critical detail: after any update, commands, agents, and skills only reload on session restart. The command tells you this clearly and suggests restarting Claude Code to pick up changes.

## Syntax & Options

```
/nxtg-forge:update [--check] [--plugin] [--config]
```

| Option | Description |
|--------|------------|
| `--check` | Only check what version is available without making changes |
| `--plugin` | Only update the plugin itself, skip project config check |
| `--config` | Only check and update project governance config and hooks |

## When to Use It

- **After a new Forge release**: Update to get the latest commands, agents, and skills.
- **When commands seem outdated**: If a command is missing features documented online, you may be on a stale version.
- **When `claude plugin update` says "not found"**: The plugin has its earlier name; this command moves it.

For initial installation, use `claude plugin marketplace add nxtg-ai/forge-plugin && claude plugin install nxtg-forge`. For project-level initialization, use `/nxtg-forge:init`.

## Examples

### Example 1: Standard Update

```
/nxtg-forge:update
```

```
## Forge Update

installed=nxtg-forge@nxtg-forge 3.14.15 scope=user
available=3.14.16
now=nxtg-forge@nxtg-forge 3.14.16 scope=user

## Update Complete

| Component | Status |
|-----------|--------|
| Plugin | updated to v3.14.16 |
| Governance | valid |
| Hooks | active |

**Next:** Restart Claude Code to load the new version, then /nxtg-forge:status
```

### Example 2: Check Only

```
/nxtg-forge:update --check
```

Reports the available version without making any changes. Useful for checking whether an update is available before committing to it.

### Example 3: Installed under the earlier name

```
installed=forge@forge 3.5.1 scope=user
old-name=forge@forge
moved=forge@forge -> nxtg-forge@nxtg-forge scope=user
now=nxtg-forge@nxtg-forge 3.14.16 scope=user
```

## Updating in a terminal

A version before 3.14.17 still has the earlier update command, which does not move an old name. Use these commands there.

```bash
claude plugin marketplace update nxtg-forge
claude plugin update nxtg-forge@nxtg-forge
claude plugin update nxtg-forge-orchestrator@nxtg-forge   # if you have it
```

If the update says "not found", you installed the plugin under its earlier name (before 3.6.0, March 2026). Remove it and install it again:

```bash
claude plugin list                          # shows forge@forge or nxtg-forge@forge
claude plugin uninstall forge@forge         # the name that the list shows
claude plugin marketplace remove forge
claude plugin marketplace add nxtg-ai/forge-plugin
claude plugin install nxtg-forge@nxtg-forge
```

## Power Use Cases

Run `/nxtg-forge:update --check` periodically to see if new versions are available without disrupting your session. When ready to update, run `/nxtg-forge:update` and then restart Claude Code.

If you are testing a pre-release version with `--plugin-dir`, use `/nxtg-forge:update --config` to only check project config without touching the plugin installation.

## Combines With

| Feature | Synergy |
|---------|---------|
| **/nxtg-forge:init** | Init sets up the project; update keeps the plugin current |
| **/nxtg-forge:status** | Run status after updating and restarting to verify everything works |
| **governance MCP** | MCP server code updates require a session restart to take effect |

## Level Progression

| Level | What You Get |
|-------|-------------|
| **L1 Vibe Coder** | Plugin update, move from the earlier name, and config check |

## Tips & Gotchas

- You MUST restart Claude Code after updating. Updated commands, agents, skills, and MCP server code only load on session start.
- If a step fails, the command shows the failed step and the terminal commands above. The plugin that was installed stays.
- The `--config` flag is useful when you manually updated the plugin and just need to verify project compatibility.

---

*See also: [init](../commands/init.md) | [status](../commands/status.md)*
