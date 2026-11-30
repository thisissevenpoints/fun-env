import { type FunValue, type RuntimeHost } from "./types.js";
export interface RunResult {
    value: FunValue;
    stdout: string;
    stderr: string;
}
export declare function runSource(source: string, filename?: string, host?: Partial<RuntimeHost>): RunResult;
export declare function runFile(filename: string, host?: Partial<RuntimeHost>): RunResult;
