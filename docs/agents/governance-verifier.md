# Governance Verifier

> The judge that settles governance disputes -- gathering evidence, analyzing code, and delivering a verdict on one concern at a time.

| | |
|---|---|
| **Level** | L1 Vibe Coder |
| **Category** | Governance & Analysis |
| **Model** | Sonnet |

---

## What It Does

The Governance Verifier rules on one governance concern: a test change without a matching implementation, an edit outside the scope of the current work, a possible breaking change, or a warning that a Forge hook has printed. It gathers evidence, analyzes the situation, and delivers a structured verdict: JUSTIFIED or REVERT RECOMMENDED.

No hook starts it. The `governance-check` hook prints an advisory warning and adds a line to the sentinel log; it never blocks. When you want to know whether such a warning matters, ask Claude for the Governance Verifier.

It is intentionally limited in scope. It does not make changes automatically, does not override user decisions, and does not block indefinitely. It provides evidence and a recommendation, then gets out of the way. The developer makes the final call.

## When to Use It

- **A warning from a hook**: When `governance-check` has printed a warning, for example about an `as any` cast, and you want to know whether the code is justified.
- **Test-implementation mismatch verification**: When test expectations change and you need to verify that the test change aligns with actual implementation behavior.
- **Scope validation**: When edits touch files outside the current directive's boundaries and you need a quick ruling on whether the scope expansion is justified.

Do not use this agent for broad governance audits -- the Oracle handles strategic alignment. Do not use it for test quality auditing -- that is the CRUCIBLE Detective's domain.

## How It Works

1. **Parse the Concern**: Extracts the file(s) involved, the concern type (test-mismatch, scope-creep, security, breaking-change), and the specific claim.
2. **Gather Evidence**: Reads the relevant implementation code, test file, type definitions, and git history. For scope concerns, reads `.claude/governance.json` for directive boundaries.
3. **Analyze and Verdict**: Compares the evidence against the concern. Produces a structured verdict with the evidence chain.
4. **Report**: Logs the verification result to the sentinel log for audit trail and presents the verdict to the developer.

## Examples

### Example 1: Test-Implementation Mismatch Verified

```
User: "Verify this governance concern about test changes"

Governance Verifier:
  - Concern: Test expects null, but previous test expected undefined
  - Evidence: Implementation at src/services/UserService.ts:100
    returns `queuedTask?.task || null`
  - Return type: AgentTask | null
  - Git history: No recent changes to return type
  - Verdict: JUSTIFIED
  - Reasoning: Implementation explicitly returns null. Test change
    aligns with implementation. Proceed.
```

### Example 2: Scope Creep Flagged and Confirmed

```
User: "A database file changed during the UI refactoring. Is that in scope?"

Governance Verifier:
  - Directive: "Refactor UI components for accessibility"
  - Changed file: src/database/schema.sql
  - Workstream boundary: src/components/**, src/pages/**
  - Evidence: schema.sql adds a column for aria-label storage
  - Verdict: JUSTIFIED (borderline)
  - Reasoning: Schema change supports the accessibility refactor
    but expands scope. Recommend creating a separate migration
    workstream to keep boundaries clean.
```

### Example 3: Unjustified Change Caught

```
User: "The token validator was changed in this branch. Should it be?"

Governance Verifier:
  - Changed file: src/auth/token-validator.ts
  - Change: Token expiry check modified from < to <=
  - Current directive: "Add dark mode to dashboard"
  - Verdict: REVERT RECOMMENDED
  - Reasoning: Auth token validation change has no connection to
    dark mode work. This change affects security-critical code and
    should be a separate, reviewed workstream.
```

## Power Use Cases

**After Autonomous Work**: Read the warnings in the sentinel log, and have the Governance Verifier rule on the ones you doubt before you commit.

**Audit Trail for Compliance**: Every verdict is logged to the sentinel log with full evidence. This shows that governance concerns were evaluated with evidence. The log is a plain file in your project, so it is a record and not a proof.

## Combines With

| Feature | Synergy |
|---------|---------|
| **Oracle** | Oracle provides strategic alignment; Governance Verifier provides tactical, per-change verification |
| **`governance-check` hook** | The hook prints warnings; the Verifier rules on one when you ask |
| **Guardian agent** | Guardian enforces quality gates; Verifier handles governance disputes |
| **/nxtg-forge:compliance** | Full compliance check that aggregates Governance Verifier history |

## Level Progression

| Level | What You Get |
|-------|-------------|
| **L1 Vibe Coder** | Verification of a concern, scope validation, test-mismatch analysis, structured verdicts |
| **L2 Pro Builder** | The same. This agent works with Claude Code's own tools and has none of the orchestrator's |

## Tips & Gotchas

- **Do**: Name the concern when you ask: the file, and what seems wrong with it.
- **Do**: Review REVERT RECOMMENDED verdicts carefully -- they indicate a change that may be out of scope or risky.
- **Don't**: Treat JUSTIFIED verdicts as rubber stamps -- they mean the evidence supports the change, not that the change is optimal.
- **Don't**: Expect the verifier to catch architectural issues -- it handles tactical, per-change governance. The Oracle handles strategic alignment.

---

*See also: [oracle](oracle.md), [crucible-detective](crucible-detective.md)*
