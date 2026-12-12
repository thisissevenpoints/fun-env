import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { runFile, runSource } from "../dist/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cli = path.join(root, "dist", "cli.js");

function fixture(t, files) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "fun-engine-ts-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) {
    const filename = path.join(directory, name);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, source, "utf8");
  }
  return directory;
}

function quietHost() {
  return { print() {}, error() {} };
}

test("runSource executes hello and captures stdout", () => {
  const result = runSource("?. 'Hello, fun!';", "hello.fun", quietHost());
  assert.equal(result.value, "Hello, fun!");
  assert.equal(result.stdout, "Hello, fun!\r\n");
  assert.equal(result.stderr, "");
});

test("runFile initializes a module once, merges exports and exposes its environment by alias", (t) => {
  const directory = fixture(t, {
    "counter.fun": "?. 'module-init'; var answer = 42; fun twice(x) { return x * 2; };",
    "main.fun": "use 'counter.fun'; use './counter.fun' as counter; ?. answer; ?. twice(21); ?. counter.answer; ?. counter.twice(5);",
  });
  const result = runFile(path.join(directory, "main.fun"), quietHost());
  assert.equal(result.stdout, "module-init\r\n42\r\n42\r\n42\r\n10\r\n");
});

test("module paths are relative to the importing file", (t) => {
  const directory = fixture(t, {
    "lib/value.fun": "var value = 7;",
    "lib/use.fun": "use 'value.fun'; fun get() { return value; };",
    "main.fun": "use 'lib/use.fun' as lib; ?. lib.get();",
  });
  assert.equal(runFile(path.join(directory, "main.fun"), quietHost()).stdout, "7\r\n");
});

test("cyclic module dependencies fail instead of recursing", (t) => {
  const directory = fixture(t, {
    "a.fun": "use 'b.fun';",
    "b.fun": "use 'a.fun';",
  });
  assert.throws(() => runFile(path.join(directory, "a.fun"), quietHost()), /循环依赖/);
});

test("a failing run preserves stdout and returns a nonzero CLI exit code", (t) => {
  const directory = fixture(t, { "bad.fun": "?. 'before-error'; missingBuiltin();" });
  assert.throws(
    () => runFile(path.join(directory, "bad.fun"), quietHost()),
    (error) => error.stdout === "before-error\r\n" && error.stderr === "",
  );

  const child = spawnSync(process.execPath, [cli, path.join(directory, "bad.fun")], { encoding: "utf8" });
  assert.equal(child.status, 1);
  assert.match(child.stdout, /^before-error\r?\n/);
  assert.ok(child.stderr.length > 0);
});

test("CLI reports usage and missing-file errors with distinct exit codes", () => {
  const usage = spawnSync(process.execPath, [cli], { encoding: "utf8" });
  assert.equal(usage.status, 2);
  assert.match(usage.stderr, /Usage:/);

  const missing = spawnSync(process.execPath, [cli, "does-not-exist.fun"], { encoding: "utf8" });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /does-not-exist\.fun/);
});
