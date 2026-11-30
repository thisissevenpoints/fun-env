import { fileURLToPath } from "node:url";
import path from "node:path";
import { FunError, runFile } from "./index.js";
export function parseArgs(args) {
    let file;
    let verbose = false;
    let key;
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === "-v") {
            verbose = true;
        }
        else if (arg === "-key") {
            const value = args[index + 1];
            if (!value || value.startsWith("-"))
                throw new Error("-key 需要指定 key.ini 路径");
            key = value;
            index += 1;
        }
        else if (arg.startsWith("-key:")) {
            key = arg.slice(5);
            if (!key)
                throw new Error("-key 需要指定 key.ini 路径");
        }
        else if (arg.startsWith("-")) {
            throw new Error(`未知选项: ${arg}`);
        }
        else if (file === undefined) {
            file = arg;
        }
        else {
            throw new Error(`只能运行一个文件: ${arg}`);
        }
    }
    if (!file)
        throw new Error("缺少要运行的 file.fun 文件");
    if (path.extname(file).toLowerCase() !== ".fun")
        throw new Error("仅支持 .fun 源文件");
    return { file, verbose, key };
}
function formatError(error) {
    if (error instanceof FunError && error.loc) {
        const location = `${error.loc.line}:${error.loc.column}`;
        return `${error.kind === "parse" ? "Parse error" : "Runtime error"} at ${location}: ${error.message}\n`;
    }
    return `${error instanceof Error ? error.message : String(error)}\n`;
}
export function main(args = process.argv.slice(2)) {
    let options;
    try {
        options = parseArgs(args);
    }
    catch (error) {
        process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        process.stderr.write("Usage: node dist/cli.js <file.fun> [-v] [-key:<key.ini>]\n");
        return 2;
    }
    if (options.verbose)
        process.stdout.write("Fun for TypeScript 0.1.0\n");
    try {
        // runFile's default host streams directly; the CLI owns terminal output so
        // buffered output can still be flushed before a failing program exits.
        const result = runFile(options.file, { print() { }, error() { } });
        process.stdout.write(result.stdout);
        process.stderr.write(result.stderr);
        if (options.key)
            process.stderr.write(`warning: -key=${options.key} 暂不支持中文关键字别名；已按英文关键字运行\n`);
        return 0;
    }
    catch (error) {
        const captured = error;
        if (typeof captured.stdout === "string")
            process.stdout.write(captured.stdout);
        if (typeof captured.stderr === "string")
            process.stderr.write(captured.stderr);
        process.stderr.write(formatError(error));
        return 1;
    }
}
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
    process.exitCode = main();
}
