import { Environment } from "./environment.js";
import type { FunValue, Program, SourceLocation } from "./types.js";
export interface EvaluationOptions {
    host: {
        print(text: string): void;
        error(text: string): void;
        readFile(path: string): string;
        writeFile(path: string, text: string): void;
    };
    loadModule(path: string, from: string): Program;
}
export interface EvaluationResult {
    value: FunValue;
    environment: Environment;
}
export declare function evaluate(program: Program, environment: Environment, options: EvaluationOptions, loc?: SourceLocation): EvaluationResult;
