import fs from "node:fs";
import path from "node:path";
import { Environment } from "./environment.js";
import { installBuiltins } from "./builtins.js";
import { evaluate } from "./evaluator.js";
import { parse } from "./parser.js";
import { tokenize } from "./lexer.js";
import { ExitSignal, FunError } from "./types.js";
const defaultHost = {
    print: (text) => { process.stdout.write(text); },
    error: (text) => { process.stderr.write(text); },
    readFile: (filename) => fs.readFileSync(filename, "utf8"),
    writeFile: (filename, text) => { fs.writeFileSync(filename, text, "utf8"); },
};
function moduleKey(filename) {
    const resolved = path.resolve(filename);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
/** Find imports in any statement/expression body, including functions and classes. */
function moduleRequests(value) {
    if (Array.isArray(value))
        return value.flatMap(moduleRequests);
    if (!value || typeof value !== "object")
        return [];
    const node = value;
    const requests = node.kind === "use" && typeof node.path === "string" ? [node.path] : [];
    return requests.concat(Object.values(node).flatMap(moduleRequests));
}
function moduleLoader(state, host) {
    const load = (request, from) => {
        const source = path.isAbsolute(from) ? from : path.resolve(from);
        const filename = path.resolve(path.dirname(source), request);
        const key = moduleKey(filename);
        const cycleAt = state.visiting.indexOf(key);
        if (cycleAt >= 0) {
            const chain = [...state.visiting.slice(cycleAt), key].map((item) => path.basename(item));
            throw new FunError("runtime", `循环依赖: ${chain.join(" -> ")}`);
        }
        const cached = state.programs.get(key);
        if (cached)
            return cached;
        const program = parse(tokenize(host.readFile(filename), filename), filename);
        // Cache before descending so repeated non-cyclic imports reuse the same AST.
        state.programs.set(key, program);
        state.visiting.push(key);
        try {
            for (const dependency of moduleRequests(program.body))
                load(dependency, program.filename);
            return program;
        }
        finally {
            state.visiting.pop();
        }
    };
    return load;
}
function execute(source, filename, suppliedHost) {
    let stdout = "";
    let stderr = "";
    const underlyingHost = { ...defaultHost, ...suppliedHost };
    const host = {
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
    const options = {
        host,
        loadModule: moduleLoader({ programs: new Map(), visiting: [] }, host),
    };
    try {
        const result = evaluate(program, environment, options);
        return { value: result.value, stdout, stderr };
    }
    catch (error) {
        // The evaluator normally consumes ExitSignal; keep direct/custom evaluators safe.
        if (error instanceof ExitSignal)
            return { value: undefined, stdout, stderr };
        if (error instanceof Error) {
            const captured = error;
            captured.stdout = stdout;
            captured.stderr = stderr;
        }
        throw error;
    }
}
export function runSource(source, filename = "<input>", host) {
    return execute(source, filename, host);
}
export function runFile(filename, host) {
    const resolvedHost = { ...defaultHost, ...host };
    return execute(resolvedHost.readFile(filename), path.resolve(filename), resolvedHost);
}
