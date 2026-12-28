# /nxtg-forge:restore

> Restore project state from a previously saved checkpoint, or drop everything that the last feature run made.

| | |
|---|---|
| **Level** | L1 Vibe Coder |
| **Category** | State Management |
| **Syntax** | `/nxtg-forge:restore [checkpoint-name \| last-run] [--preview]` |

---

## What It Does

`/nxtg-forge:restore` is the dedicated restoration command -- a focused shortcut for `/nxtg-forge:checkpoint restore`. When you provide a checkpoint ID, it reads the saved state, displays a side-by-side comparison of the checkpoint state versus your current state (branch, commit, uncommitted changes), and offers to restore the governance configuration. When no ID is provided, it lists all available checkpoints and lets you choose interactively.

The command prioritizes safety. It shows you exactly what will change before doing anything, warns if you have uncommitted changes that could be affected, and suggests creating a new checkpoint of your current state before restoring. Git state is displayed for reference but not automatically restored -- you get the exact git commands to run if you want to return to the checkpoint's code state, keeping destructive operations under your explicit control.

Without this command, restoring means remembering which checkpoint file to read, manually parsing the JSON, comparing it to your current state, and copying governance values by hand. `/nxtg-forge:restore` handles all of that with safety checks at every step.

## Syntax & Options

```
/nxtg-forge:restore [checkpoint-name | last-run] [--preview]
```

| Option | Description |
|--------|------------|
| `checkpoint-name` | The ID of the checkpoint to restore. If omitted, shows an interactive list of all checkpoints. |
| `last-run` | Drop everything that the last run of `/nxtg-forge:feature` made. See below. |
| `--preview` | Show what would be restored without making any changes. |

## Drop What the Last Feature Run Made

```
/nxtg-forge:restore last-run
```

`/nxtg-forge:feature` keeps a picture of your files before it writes anything. This one step then

- removes the files that the run made, with the folders it made for them,
- puts back the files that it changed or deleted, byte for byte, with their permissions, and what was staged in git,
- touches nothing else. What you had before the run is as it was, saved in git or not, with the two limits below: your changes *while* the run works, and files that git ignores.

It works on files, not on git: it makes no commit, and it changes no branch and no stash. A copy of what it dropped stays in `.git/forge-undo`; the command names the folder.

**What to know:**

- **Your own changes after the run are kept.** A file that you changed after the run stays as it is, and is named. What you change *while* the run works cannot be told apart from the run, and goes with it.
- **Files that git ignores are not in the picture**, for example `node_modules`, built files, and usually `.env`. New ones are named; a changed one is not noticed.
- **A commit made during the run stays.** The agents are told not to commit.
- **Not possible** in a project without git, with more than 50,000 files, or with more than 1 GB of them. The feature command says so before it starts. A repository inside yours is not in the picture.
- **Only the last run**, and for 7 days at most. The picture is in the folder `.git/forge-undo`, readable for you alone, and never pushed. It takes about as much room as the files of the project; the feature command names the size.

### Files of runs before v3.15.0

From v3.3.0 to v3.14.22 the agents of `/nxtg-forge:feature` worked in copies of the project, and their files stayed there. `restore last-run` does not know these copies. To look, run this in your project:

```bash
git worktree list                                             # a line with .claude/worktrees/ is such a copy; its branch stands in [ ]
git -C .claude/worktrees/<name> status --short                # files that the agent changed and did not commit
git -C .claude/worktrees/<name> log --oneline <your branch>..HEAD   # commits that the agent made there
```

Look at both: after a commit, `status` prints nothing although there is work in the copy. Take over what you want to keep. Then, to delete a copy:

```bash
git worktree remove --force .claude/worktrees/<name>   # deletes the copy, with the files in it that are not committed
git branch -D <branch of the copy>                     # the branch stays until you delete it, and its commits with it
```

If git says that the copy is locked, run `git worktree unlock .claude/worktrees/<name>` first, but only when no Claude Code session still works in it.

## When to Use It

- **After a failed experiment**: Your refactoring broke something and you want to get back to a known-good state.
- **After deployment issues**: Roll back to the pre-deploy checkpoint created by `/nxtg-forge:deploy`.
- **Session recovery**: Restore the checkpoint from the end of your last session to regain context.

This command is a shortcut for `/nxtg-forge:checkpoint restore`. For the full checkpoint management suite (save, list, clear), use `/nxtg-forge:checkpoint`.

## Examples

### Example 1: Restore a Specific Checkpoint

```
/nxtg-forge:restore before-auth-refactor
```

```
RESTORE PREVIEW
================
Checkpoint: before-auth-refactor
Saved: 2026-03-29T10:30:00Z
Branch at save: feature/auth
Commit at save: a1b2c3d

Current state:
  Branch: feature/auth
  Commit: e7f8g9h
  Uncommitted changes: 2

This will restore:
  - Governance state from checkpoint
  - Git info displayed for reference (not auto-restored)

Tip: Save current state first with /nxtg-forge:checkpoint save before-restore
```

### Example 2: Interactive Selection

```
/nxtg-forge:restore
```

Lists all checkpoints and asks you to choose:

```
Available checkpoints:
  1. before-auth-refactor (2026-03-29T10:30:00Z)
  2. cp-20260329-090000 (2026-03-29T09:00:00Z)

Which checkpoint to restore?
```

### Example 3: Preview Only

```
/nxtg-forge:restore before-auth-refactor --preview
```

Shows the full diff between checkpoint state and current state without making any changes.

## Power Use Cases

Use `--preview` to compare your current state against multiple checkpoints before deciding which one to restore. This is useful when you have several experimental branches and want to see which checkpoint represents the best starting point.

Chain `/nxtg-forge:checkpoint save safety-net` then `/nxtg-forge:restore {target}` to create a rollback point for the rollback itself -- belt and suspenders when working with critical code.

## Combines With

| Feature | Synergy |
|---------|---------|
| **/nxtg-forge:checkpoint** | Full checkpoint management (save, list, clear); restore is a focused shortcut |
| **/nxtg-forge:deploy** | Restore from automatic pre-deploy checkpoints when deployments cause issues |
| **/nxtg-forge:status** | Check project health after restoring to verify the restored state is healthy |

## Level Progression

| Level | What You Get |
|-------|-------------|
| **L1 Vibe Coder** | Full restore with preview, diff comparison, interactive selection, and safety warnings |

## Tips & Gotchas

- Governance state (`governance.json`) is directly restorable. Git state is shown for reference only -- you control whether to run the git commands.
- Always check for uncommitted changes before restoring. The command warns you, but it is your responsibility to stash or commit first.
- The suggestion to save current state before restoring is practical -- create `before-restore` checkpoints so you can undo the undo.
- If the checkpoint file is corrupt or missing, the command shows available checkpoints so you can pick a different one.

---

*See also: [checkpoint](../commands/checkpoint.md) | [deploy](../commands/deploy.md) | [status](../commands/status.md)*
