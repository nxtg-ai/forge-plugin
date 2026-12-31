// Rust and Go test files count as test files, and are not counted as source. Before, a Rust project with
// 593 test cases had 0 test files, so health said "Test Coverage: No tests found" and scored 0 of 20.

import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getCodeMetrics, getHealthScore } from "../tools.mjs";

let dir;
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = undefined; });

function project(files) {
  dir = mkdtempSync(join(tmpdir(), "forge-test-files-"));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return dir;
}

describe("test files by language", () => {
  it("Rust: *.rs under tests/ are test files, not source", () => {
    const m = getCodeMetrics(project({
      "Cargo.toml": '[package]\nname = "r"\nversion = "0.1.0"\n',
      "src/lib.rs": "pub fn a() -> u8 { 1 }\n",
      "src/main.rs": "fn main() {}\n",
      "tests/cli.rs": "#[test]\nfn t1() {}\n#[test]\nfn t2() {}\n",
      "tests/common/mod.rs": "pub fn helper() {}\n",
    }));
    expect(m.projectType).toBe("rust");
    expect(m.sourceFiles).toBe(2);
    expect(m.testFiles).toBe(2);
    expect(m.testCaseCount).toBe(2);
  });

  it("Rust: test attributes with arguments count as test cases, #[cfg(test)] does not", () => {
    const m = getCodeMetrics(project({
      "Cargo.toml": '[package]\nname = "r"\nversion = "0.1.0"\n',
      "src/lib.rs": [
        "#[test]",
        "fn a() {}",
        '#[tokio::test(flavor = "multi_thread")]',
        "async fn b() {}",
        "#[test_case(1)]",
        "#[test_case(2)]",
        "fn c(n: u8) {}",
        "#[actix_web::test]",
        "async fn d() {}",
        "#[cfg(test)]",
        "mod tests {}",
        "",
      ].join("\n"),
    }));
    expect(m.projectType).toBe("rust");
    expect(m.testCaseCount).toBe(5);
  });

  it("Rust: tests marked by other crates count, any path before ::test and wasm_bindgen_test; testing and cfg(test) do not", () => {
    const m = getCodeMetrics(project({
      "Cargo.toml": '[package]\nname = "r"\nversion = "0.1.0"\n',
      "src/lib.rs": [
        "#[test]",
        "#[traced_test]",
        "fn plain() {}",
        '#[sqlx::test(migrations = "db")]',
        "async fn with_a_database() {}",
        "#[async_std::test]",
        "async fn with_async_std() {}",
        "#[wasm_bindgen_test]",
        "fn in_the_browser() {}",
        "#[my_crate::testing]",
        "fn not_a_test() {}",
        "#[cfg(test)]",
        "mod tests {}",
        "",
      ].join("\n"),
    }));
    expect(m.projectType).toBe("rust");
    expect(m.testCaseCount).toBe(4);
  });

  it("Go: *_test.go are test files, not source", () => {
    const m = getCodeMetrics(project({
      "go.mod": "module example.com/g\n\ngo 1.22\n",
      "main.go": "package main\nfunc main() {}\n",
      "main_test.go": "package main\nimport \"testing\"\nfunc TestA(t *testing.T) {}\n",
    }));
    expect(m.sourceFiles).toBe(1);
    expect(m.testFiles).toBe(1);
  });

  it("Go: TestMain is not a test case, fuzz targets are, and helpers taking *testing.T are not", () => {
    const m = getCodeMetrics(project({
      "go.mod": "module example.com/g\n\ngo 1.22\n",
      "main.go": "package main\nfunc main() {}\n",
      "g_test.go": [
        "package main",
        "import (",
        "\t\"os\"",
        "\t\"testing\"",
        ")",
        "func TestMain(m *testing.M) { os.Exit(m.Run()) }",
        "func TestA(t *testing.T) {}",
        "func FuzzB(f *testing.F) {}",
        "func FuzzC(f *testing.F) {}",
        "func newServer(t *testing.T) {}",
        "",
      ].join("\n"),
    }));
    expect(m.projectType).toBe("go");
    expect(m.testCaseCount).toBe(3);
  });

  it("Python: test_*.py and *_test.py are test files, not source", () => {
    const m = getCodeMetrics(project({
      "pyproject.toml": '[project]\nname = "p"\n',
      "app.py": "def f():\n    return 1\n",
      "test_app.py": "def test_f():\n    assert True\n",
      "app_test.py": "def test_g():\n    assert True\n",
    }));
    expect(m.sourceFiles).toBe(1);
    expect(m.testFiles).toBe(2);
  });

  it("Python: async def test_ functions count as test cases, at any indentation", () => {
    const m = getCodeMetrics(project({
      "pyproject.toml": '[project]\nname = "p"\n',
      "test_a.py": [
        "def test_a():", "    pass", "",
        "async def test_b():", "    pass", "",
        "class TestC(IsolatedAsyncioTestCase):",
        "    async def test_c(self):", "        pass", "",
        "async  def  test_d():", "    pass", "",
        "async def make_test_user():", "    pass", "",
        "def make_test_db():", "    pass", "",
        "# async def test_commented():", "",
      ].join("\n"),
    }));
    expect(m.testCaseCount).toBe(4);
  });

  it("health scores test cases even when no file is a separate test file (Rust inline tests)", () => {
    const root = project({
      "Cargo.toml": '[package]\nname = "r"\nversion = "0.1.0"\n',
      "src/lib.rs": "pub fn a() -> u8 { 1 }\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn a() {}\n}\n",
    });
    const m = getCodeMetrics(root);
    expect(m.testFiles).toBe(1); // lib.rs holds them, so it is a test file as well as a source file
    expect(m.testCaseCount).toBe(1);
    const check = getHealthScore(root).checks.find((c) => c.name === "Test Coverage");
    expect(check.note).not.toBe("No tests found");
    expect(check.points).toBeGreaterThan(0);
  });
});
