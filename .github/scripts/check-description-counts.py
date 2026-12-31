#!/usr/bin/env python3
"""The component counts we state must match what ships: plugin.json's description, the README and the docs below.

This script does not count. counts.mjs does, and it also writes the counts.json that each release carries:
  agents, commands, skills     = files of that kind          hook_registrations = hook commands in hooks/hooks.json
  hook_scripts                 = distinct scripts they run   blocking_guards    = the PreToolUse security-* scripts
  mcp_tools                    = what the governance server answers to tools/list
A number a file states is checked; a file does not have to state one. Each red line names the wrong and the right one.

  --github "<text>"   checks only this text, the description of the repository on GitHub (repo-description.yml, at each release)
"""
import json, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
DOCS = ["README.md", "CLAUDE.md", "FORGE-DIFFERENTIATORS.md", "UAT-GUIDE.md", "docs/README.md", "docs/LEVELS.md", "docs/GLOSSARY.md",
        "docs/C-02-quick-start-l1.md", "docs/C-12-three-levels.md", "docs/C-12-mcp-tools.md",
        "docs/agents/README.md", "docs/commands/README.md"]
# How each count is worded. "12 MCP tools" alone is not here: it can mean the orchestrator's.
PHRASES = {
    "agents": r"(\d+) (?:specialized |AI )?agents\b|^### (\d+) Agents$|(\d+) agent (?:definitions|specs|\.md files)\b",
    "commands": r"(\d+) (?:slash )?commands\b|^### (\d+) Slash Commands$",
    "skills": r"(\d+) (?:knowledge )?skills\b|^### (\d+) Skills$|(\d+) skill directories\b|(\d+) (?:skill|knowledge) modules\b",
    "hook_registrations": r"(\d+) hook registrations\b",
    "hook_scripts": r"(\d+) hook scripts\b|^### (\d+) Hook Scripts$",
    "blocking_guards": r"(\d+) blocking security guards\b",
    "mcp_tools": r"(\d+) (?:MCP )?governance tools\b|governance-mcp\b[^\n|]{0,40}?\b(\d+) tools\b",
}
README_ROWS = {"Slash commands": "commands", "Specialized agents": "agents", "Knowledge skills": "skills",
               "Security hooks": "blocking_guards", "MCP governance tools": "mcp_tools"}

counted = json.loads(subprocess.run(["node", str(ROOT / ".github/scripts/counts.mjs"), str(ROOT)],
                                    check=True, capture_output=True, text=True).stdout)["counts"]
red, checked = [], 0

def compare(where, stated, key):
    global checked
    checked += 1
    if key not in counted:
        red.append(f"{where} says {stated} for {key}, which counts.mjs could not measure")
    elif int(stated) != counted[key]:
        red.append(f"{where} says {stated} for {key}; the right number is {counted[key]}")

def finish():
    for r in red:
        print(f"  RED  {r}")
    print(f"description-counts: {len(red)} red over {checked} counts checked {counted}")
    sys.exit(1 if red else 0)

if sys.argv[1:2] == ["--github"]:
    for key, phrase in PHRASES.items():
        for m in re.finditer(phrase, sys.argv[2]):
            compare("the description on GitHub", next(g for g in m.groups() if g), key)
    if not checked:
        red.append("the description on GitHub states no count that this check can read, so nothing was compared")
    finish()

desc = json.loads((ROOT / "plugins/nxtg-forge/.claude-plugin/plugin.json").read_text(encoding="utf-8"))["description"]
for key, phrase in {**PHRASES, "hook_registrations": r"(\d+) hooks\b"}.items():
    for m in re.finditer(phrase, desc):
        compare("plugin.json description", next(g for g in m.groups() if g), key)
for stale in re.findall(r"\d+ security hooks\b", desc):
    red.append(f"plugin.json description says '{stale}': state hooks and blocking security guards separately")

for name in DOCS:
    for n, line in enumerate((ROOT / name).read_text(encoding="utf-8").splitlines(), 1):
        for key, phrase in PHRASES.items():
            for m in re.finditer(phrase, line):
                compare(f"{name}:{n}", next(g for g in m.groups() if g), key)
        row = re.match(r"\| ([^|]+?) \| (\d+) \|", line) if name == "README.md" else None
        if row and row[1] in README_ROWS:
            compare(f"{name}:{n}", row[2], README_ROWS[row[1]])

finish()
