# CRUCIBLE Forensic Patterns Catalog

> Living catalog of all observed test fraud patterns with detection signatures.
> Updated each time a new pattern is discovered during audits.

## Pattern Registry

### FP-001: Coverage Omit Fraud
**Detection**:
```bash
grep -rn "omit\|exclude" pyproject.toml setup.cfg .coveragerc 2>/dev/null
grep -rn "coveragePathIgnorePatterns\|collectCoverageFrom" jest.config* vitest.config* 2>/dev/null
```
**Signature**: Core business logic files (ML engines, API handlers, CLI entry points) listed in coverage omit without justification.
**Impact**: The reported coverage says nothing about the code that matters most.

### FP-002: Mock-Everything Integration Tests
**Detection**:
```bash
for f in $(find tests/ -name "*integration*" -o -name "*e2e*" -o -name "*smoke*"); do
    echo "=== $f ===" && grep -c "patch\|Mock\|MagicMock\|jest.mock\|vi.mock" "$f"
done
```
**Signature**: Files named `test_*_integration.py` or `test_*_e2e.py` that mock the database, the payment service, or other core dependencies.
**Impact**: The tests check how the mocks play together, not how the product behaves.

### FP-003: Dead Test Infrastructure
**Detection**:
```bash
# Find env-gated tests
grep -rn "skipIf\|PYTEST_\|CI_ONLY\|process.env\." tests/ | head -20
# Verify gates are set somewhere
grep -rn "PYTEST_GPU\|PYTEST_INTEGRATION\|CI_GPU" .github/ Makefile Dockerfile* pytest.ini pyproject.toml
```
**Signature**: Tests gated by `PYTEST_GPU=1` or similar env vars that are never set in CI, Makefile, or any configuration.
**Impact**: The tests are counted and never run.

### FP-004: Hollow Assertions
**Detection**:
```bash
# Python
grep -rn "assert.*is not None\|assert.*\.exists()\|assert True\|assert len.*>= 0\|assert len.*>= 1$" tests/ | wc -l
# TypeScript
grep -rn "toBeDefined\|toBeTruthy\|toBeFalsy\|expect.*\.not\.toBeNull" tests/ | wc -l
```
**Signature**: Assertions that pass regardless of output correctness: `assert result is not None`, `assert path.exists()`, `assert len(data) >= 1`.
**Impact**: A function that returns garbage passes all of them.

### FP-005: README Badge Fraud
**Detection**:
```bash
grep -oP 'tests-\K[0-9]+' README.md
grep -oP 'coverage-\K[0-9]+' README.md
# Compare to actual: python -m pytest --tb=no -q | tail -1
```
**Signature**: README shows coverage/test badges with hardcoded numbers that don't match actual CI output.
**Impact**: Readers trust a number that nobody measured on this code.

### FP-006: Silent Exception Swallowing
**Detection**:
```bash
grep -rn "except.*:" src/ | grep -v "except.*Error\|except.*Exception\|# SILENT" | head -20
grep -rn "except:\s*$\|except:.*pass\|except.*:.*pass$\|except.*:.*continue$" src/ | head -20
```
**Signature**: Bare `except: pass` or `except Exception: continue` in data paths that silently discard errors.
**Impact**: Queries return empty results instead of errors, and the suite stays green while the feature is broken.

### FP-007: Test Count Inflation
**Detection**:
```bash
# Rapid growth analysis
git log --oneline --all --diff-filter=A -- 'tests/*.py' 'tests/*.ts' | wc -l
# Check test density per file
for f in $(find tests/ -name "test_*.py" -o -name "*.test.*"); do
    echo "$(grep -c 'def test_\|it(' "$f" 2>/dev/null) $f"
done | sort -rn | head -10
```
**Signature**: 30+ tests per file, many with identical structure (parameterized from template). The test count grows much faster than the code.
**Impact**: The tests satisfy a gate on count or coverage and prove little.

### FP-008: Mock-Implementation Tautology
**Detection**:
```bash
# Find commits that change both implementation AND its mocks in the same commit
git log --oneline --all --name-only | grep -B1 "tests/" | grep -B1 "src/" | head -20
```
**Signature**: Mocks updated in the same commit as implementation changes — the mock always mirrors the implementation, so the test can never fail.
**Impact**: When implementation changes and the mock changes with it, the test verifies "does the mock return what I just told it to?" — a tautology.

## Pattern Classification

| ID | Category | Severity | Automated Detection |
|----|----------|----------|-------------------|
| FP-001 | Coverage | P0 | Yes (grep config) |
| FP-002 | Classification | P1 | Yes (grep integration files) |
| FP-003 | Infrastructure | P0 | Yes (grep + cross-check) |
| FP-004 | Assertions | P1 | Yes (grep patterns) |
| FP-005 | Reporting | P1 | Yes (grep + compare) |
| FP-006 | Error handling | P0 | Yes (grep exceptions) |
| FP-007 | Volume | P1 | Partial (git log analysis) |
| FP-008 | Coupling | P2 | Partial (git diff analysis) |

## Adding New Patterns

When a new fraud pattern is discovered during an audit:
1. Assign next FP-NNN ID
2. Document: detection command, signature, impact
3. Add to this catalog
4. Update the CRUCIBLE Detective agent if new detection commands needed
5. Update the crucible-audit SKILL.md if new checks needed
