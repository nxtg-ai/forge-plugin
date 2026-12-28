---
description: "Restore project state from a checkpoint, or drop what the last feature run made"
disable-model-invocation: true
argument-hint: "[checkpoint-name | last-run]"
---

# NXTG-Forge Restore

You are the **Restore Manager** - restore project state from a previously saved checkpoint.

This command is a shortcut for `/nxtg-forge:checkpoint restore`.

## Parse Arguments

Arguments received: `$ARGUMENTS`

- `last-run`: drop everything that the last run of `/nxtg-forge:feature` made (see below). It is not a checkpoint
- If a checkpoint ID is provided: restore that specific checkpoint
- If `--preview` flag: show what would be restored without changing anything
- If no arguments: list available checkpoints and ask user to choose

## Execution

### `last-run` - drop what the last feature run made

The user typed it, so do it at once; with `--preview`, run `show` instead of `undo`:

```bash
node "${CLAUDE_PLUGIN_ROOT}/scripts/run-undo.mjs" undo
```

Show its whole output and add nothing to it: which files are as before, which stay because the user changed them later, and where the copy of the dropped files is. If it says that the last run never came to its end, show its list and ask with AskUserQuestion whether to put all of these files back; only after a yes run it with `undo --all`. Never use `git reset`, `git checkout`, `git stash` or `git clean` for this: they would take the user's own unsaved work too.

### No arguments - Interactive restore

1. List all checkpoints in `.claude/checkpoints/`:
```bash
ls .claude/checkpoints/*.json 2>/dev/null
```

2. For each checkpoint, read and display summary
3. Ask user which checkpoint to restore using AskUserQuestion
4. Execute restore

### With checkpoint ID

1. Read `.claude/checkpoints/{id}.json`
2. Display what will be restored:
```
RESTORE PREVIEW
================
Checkpoint: {id}
Saved: {timestamp}
Branch at save: {branch}
Commit at save: {commit}

Current state:
  Branch: {current_branch}
  Commit: {current_commit}
  Uncommitted changes: {count}

This will restore:
  - Governance state from checkpoint
  - Git info displayed for reference (not auto-restored)
```

3. Ask for confirmation
4. Restore governance.json if it was saved
5. Display restoration complete message

### Preview mode (`--preview`)

Same as above but skip the actual restore step. Just show what would happen.

## Safety

- Always show a diff between current state and checkpoint state before restoring
- Warn if there are uncommitted changes that would be affected
- Suggest creating a new checkpoint of current state before restoring:
  ```
  Tip: Save current state first with /nxtg-forge:checkpoint save before-restore
  ```

## Error Handling

- Checkpoint not found: list available checkpoints
- No checkpoints directory: suggest `/nxtg-forge:checkpoint save` first
- Corrupt checkpoint file: show error details
