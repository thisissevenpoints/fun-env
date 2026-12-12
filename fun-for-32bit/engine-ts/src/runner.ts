import fs from "node:fs";
import path from "node:path";
import { Environment } from "./environment.js";
import { installBuiltins } from "./builtins.js";
import { evaluate, type EvaluationOptions } from "./evaluator.js";
import { parse } from "./parser.js";
import { tokenize } from "./lexer.js";
import { ExitSignal, FunError, type FunValue, type Program, type RuntimeHost } from "./types.js";

export interface RunResult {
  value: FunValue;
  stdout: string;
  stderr: string;
}

const defaultHost: RuntimeHost = {
  print: (text) => { process.stdout.write(text); },
  error: (text) => { process.stderr.write(text); },
  readFile: (filename) => fs.readFileSync(filename, "utf8"),
  writeFile: (filename, text) => { fs.writeFileSync(filename, text, "utf8"); },
};

interface ModuleState {
  programs: Map<string, Program>;
  visiting: string[];
}

interface CapturedError extends Error {
  stdout?: string;
  stderr?: string;
}

function moduleKey(filename: string): string {
  const resolved = path.resolve(filename);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

/** Find imports in any statement/expression body, including functions and classes. */
function moduleRequests(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(moduleRequests);
  if (!value || typeof value !== "object") return [];
  const node = value as Record<string, unknown>;
  const requests = node.kind === "use" && typeof node.path === "string" ? [node.path] : [];
  return requests.concat(Object.values(node).flatMap(moduleRequests));
}

function moduleLoader(state: ModuleState, host: RuntimeHost): EvaluationOptions["loadModule"] {
  const load = (request: string, from: string): Program => {
    const source = path.isAbsolute(from) ? from : path.resolve(from);
    const filename = path.resolve(path.dirname(source), request);
    const key = moduleKey(filename);
    const cycleAt = state.visiting.indexOf(key);
    if (cycleAt >= 0) {
      const chain = [...state.visiting.slice(cycleAt), key].map((item) => path.basename(item));
      throw new FunError("runtime", `循环依赖: ${chain.join(" -> ")}`);
    }

    const cached = state.programs.get(key);
    if (cached) return cached;

    const program = parse(tokenize(host.readFile(filename), filename), filename);
    // Cache before descending so repeated non-cyclic imports reuse the same AST.
    state.programs.set(key, program);
    state.visiting.push(key);
    try {
      for (const dependency of moduleRequests(program.body)) load(dependency, program.filename);
      return program;
    } finally {
      state.visiting.pop();
    }
  };
  return load;
}

function execute(source: string, filename: string, suppliedHost?: Partial<RuntimeHost>): RunResult {
  let stdout = "";
  let stderr = "";
  const underlyingHost: RuntimeHost = { ...defaultHost, ...suppliedHost };
  const host: RuntimeHost = {
    ...underlyingHost,
    print: (text) => {
      stdout += text;
      underlyingHost.print(text);
    },
    error: (text) => {
      stderr += text;
      underlyingHost.error(text);
    },
  };
  const program = parse(tokenize(source, filename), filename);
  const environment = new Environment();
  installBuiltins(environment, host);
  const options: EvaluationOptions = {
    host,
    loadModule: moduleLoader({ programs: new Map(), visiting: [] }, host),
  };

  try {
    const result = evaluate(program, environment, options);
    return { value: result.value, stdout, stderr };
  } catch (error) {
    // The evaluator normally consumes ExitSignal; keep direct/custom evaluators safe.
    if (error instanceof ExitSignal) return { value: undefined, stdout, stderr };
    if (error instanceof Error) {
      const captured = error as CapturedError;
      captured.stdout = stdout;
      captured.stderr = stderr;
    }
    throw error;
  }
}

export function runSource(source: string, filename = "<input>", host?: Partial<RuntimeHost>): RunResult {
  return execute(source, filename, host);
}

export function runFile(filename: string, host?: Partial<RuntimeHost>): RunResult {
  const resolvedHost = { ...defaultHost, ...host };
  return execute(resolvedHost.readFile(filename), path.resolve(filename), resolvedHost);
}
