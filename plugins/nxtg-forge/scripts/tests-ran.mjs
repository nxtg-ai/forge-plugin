// Did a test run at all? Many test commands end with exit 0 when they find no test, or skip every one: unittest before
// Python 3.12, cargo test, go test, node --test, Mocha, and Vitest and Jest with --passWithNoTests. Their own output says
// it. The lines below were recorded from the real tools; tests/fixtures/none-ran has them.
const number = (text, ...words) => words.reduce((n, w) => n + Number(new RegExp(`(?:^|[^\\d.])(\\d+) ${w}\\b`).exec(text)?.[1] ?? 0), 0);

/** @returns {number|null} 0: the output says that no test ran. More: at least so many did. null: it does not say. */
export function testsRan(output) {
  let ran = 0, said = false, open = 0;
  const count = (n) => { said = true; ran += Number(n); };
  // Colours come also without a terminal, when CI is set.
  const lines = output.replace(/\u001b\[[\d;]*m/g, '').split(/\r?\n/).filter((l) => l.length < 500);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; let m;
    if ((m = /^Ran (\d+) tests? in \d/.exec(l))) { // unittest: the line after next has the skipped ones
      const skipped = /^(?:OK|NO TESTS RAN|FAILED) \(.*?\bskipped=(\d+)/.exec(lines.slice(i + 1, i + 4).find((x) => x) ?? '')?.[1];
      count(m[1] === skipped ? 0 : m[1]);
    } else if (/^ +(Running .*\(|Doc-tests )/.test(l)) open++; // cargo names each test program, and one with its own harness gives no result
    else if ((m = /^test result: \w+\. (\d+) passed; (\d+) failed;/.exec(l))) { open--; count(+m[1] + +m[2]); }
    else if (/^(ok  |\?   )\t\S/.test(l)) count(/\[no test files\]|\[no tests to run\]/.test(l) ? 0 : 1); // go, by package
    else if (/^\t\S+\t+coverage: 0\.0% of statements/.test(l)) count(0); // go with -cover: a package without test files
    else if ((m = /^(?:#|ℹ) (?:pass|fail|cancelled) +(\d+)$/.exec(l))) count(m[1]); // node --test
    else if (/^(No test files found|No tests found), exiting with code \d/.test(l) || /^ *Tests +no tests$/.test(l)) count(0); // Vitest, Jest
    else if (/^ *Tests +\d.*\(\d+\)$/.test(l) || /^Tests: .* total$/.test(l)) count(number(l, 'passed', 'failed'));
    else if ((m = /^ +(\d+) passing \(/.exec(l))) count(m[1]); // Mocha
    else if (/^(=+ )?no tests ran in \d/.test(l)) count(0); // pytest
    else if (/^(=+ )?\d+ [a-z]+(, \d+ [a-z]+)* in [\d.]+s/.test(l)) count(number(l, 'passed', 'failed', 'xfailed', 'xpassed', 'errors?'));
    else if (/\b[1-9]\d* (tests? )?(passed|passing)\b/.test(l) && !/^ *Test (Files|Suites)\b/.test(l)) ran++; // another tool in the same command
  }
  return said && open <= 0 ? ran : ran || null;
}
