import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runSource } from "../dist/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ontologyFile = process.env.FUN_ONTOLOGY ?? path.resolve(root, "..", "..", "..", "alpha", "win-mahjong", "temp", "fun-ontology.json");
const ontology = JSON.parse(fs.readFileSync(ontologyFile, "utf8"));
const quietHost = { print() {}, error() {} };
process.argv[2] ??= "ontology";
const normalize = (text) => text.replace(/\r\n?/g, "\n");

function firstDifference(expected, actual) {
  const length = Math.min(expected.length, actual.length);
  let offset = 0;
  while (offset < length && expected[offset] === actual[offset]) offset += 1;
  if (offset === expected.length && offset === actual.length) return null;
  return {
    offset,
    expected: expected.slice(offset, offset + 100),
    actual: actual.slice(offset, offset + 100),
  };
}

let passed = 0;
let failed = 0;
let skipped = 0;
for (const concept of ontology.concepts) {
  for (const [index, example] of (concept.examples ?? []).entries()) {
    const id = `${concept.id}#${String(index)}`;
    const code = example.code ?? "";
    if (/\buse\b/.test(code)) {
      skipped += 1;
      continue;
    }
    try {
      const result = runSource(code, `<ontology:${id}>`, quietHost);
      const expected = normalize(example.expect ?? "");
      const actual = normalize(result.stdout);
      const difference = firstDifference(expected, actual);
      if (difference) {
        failed += 1;
        console.error(`FAIL ${id} at offset ${String(difference.offset)}`);
        console.error(`  expected ${JSON.stringify(difference.expected)}`);
        console.error(`  actual   ${JSON.stringify(difference.actual)}`);
      } else {
        passed += 1;
      }
    } catch (error) {
      failed += 1;
      console.error(`ERROR ${id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

console.log(`Ontology examples: ${passed} passed, ${failed} failed, ${skipped} module-dependent skipped.`);
if (failed > 0) process.exitCode = 1;
