import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const demoDir = path.resolve(root, "..", "demo");
const official = process.env.FUN_EXE || path.resolve(root, "..", "fun.exe");
const tsCli = path.resolve(root, "dist", "cli.js");

// Deliberately restricted to deterministic, side-effect-free language-core demos.
// Network/UI/FFI, file-mutating, interactive, random/time and PCRE-only demos are
// not acceptance gates for this lane.
const coreDemos = [
  "all.fun",
  "assign.fun",
  "calc.fun",
  "case.fun",
  "class-base.fun",
  "class-op.fun",
  "class-sub.fun",
  "class.fun",
  "fun-default.fun",
  "fun-named.fun",
  "fun-recursion.fun",
  "fun-ref.fun",
  "fun.fun",
  "fun2-anon.fun",
  "fun2-closure.fun",
  "fun2-currying.fun",
  "fun2-math.fun",
  "fun2.fun",
  "if.fun",
  "loop-for-in.fun",
  "loop-for.fun",
  "loop-while.fun",
  "loop.fun",
  "object.fun",
  "quine.fun",
  "scope.fun",
  "set-clone.fun",
  "set.fun",
  "try.fun",
  "type.fun",
  "use.fun",
];

function normalize(bytes, encoding = "utf8") {
  return new TextDecoder(encoding).decode(bytes).replace(/\r\n?/g, "\n");
}

function run(command, args, encoding = "utf8") {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: demoDir, windowsHide: true });
    const stdout = [];
    const stderr = [];
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`${path.basename(command)} timed out after 30s`));
    }, 30_000);
    child.stdout.on("data", (chunk) => stdout.push(chunk));
    child.stderr.on("data", (chunk) => stderr.push(chunk));
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, signal, stdout: normalize(Buffer.concat(stdout), encoding), stderr: normalize(Buffer.concat(stderr), encoding) });
    });
  });
}

function firstDifference(expected, actual) {
  const length = Math.min(expected.length, actual.length);
  let offset = 0;
  while (offset < length && expected[offset] === actual[offset]) offset += 1;
  if (offset === expected.length && offset === actual.length) return null;
  const before = expected.slice(Math.max(0, offset - 24), offset);
  const line = before.split("\n").length;
  const column = offset - (before.lastIndexOf("\n") + 1) + 1;
  return {
    offset,
    line,
    column,
    expected: JSON.stringify(expected.slice(offset, offset + 80)),
    actual: JSON.stringify(actual.slice(offset, offset + 80)),
  };
}

function reportDifference(label, expected, actual) {
  const difference = firstDifference(expected, actual);
  if (!difference) return false;
  console.error(`  ${label} first difference at ${difference.line}:${difference.column} (offset ${difference.offset})`);
  console.error(`    fun.exe: ${difference.expected}`);
  console.error(`    ts CLI : ${difference.actual}`);
  return true;
}

async function compare(demo) {
  console.log(`RUN ${demo}`);
  const [reference, candidate] = await Promise.all([
    run(official, [demo], "gbk"),
    run(process.execPath, [tsCli, demo]),
  ]);
  let failed = false;
  if (reference.code !== candidate.code || reference.signal || candidate.signal) {
    console.error(`  exit: fun.exe=${reference.code}${reference.signal ? ` (${reference.signal})` : ""}, ts CLI=${candidate.code}${candidate.signal ? ` (${candidate.signal})` : ""}`);
    failed = true;
  }
  failed = reportDifference("stdout", reference.stdout, candidate.stdout) || failed;
  failed = reportDifference("stderr", reference.stderr, candidate.stderr) || failed;
  if (!failed) console.log("  OK");
  return !failed;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--list")) {
    console.log(coreDemos.join("\n"));
    return;
  }
  const unknown = args.filter((name) => !coreDemos.includes(name));
  if (unknown.length) {
    console.error(`Unknown or non-core demo: ${unknown.join(", ")}`);
    console.error(`Use --list to see the ${coreDemos.length} selected core demos.`);
    process.exitCode = 2;
    return;
  }
  const selected = args.length ? args : coreDemos;
  let passed = 0;
  for (const demo of selected) {
    try {
      if (await compare(demo)) passed += 1;
    } catch (error) {
      console.error(`  ERROR ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  console.log(`Oracle coverage: ${passed}/${selected.length} passed (${selected.length} selected core demos).`);
  if (passed !== selected.length) process.exitCode = 1;
}

await main();
