import type { Environment } from "./environment.js";
import type { FunValue, RuntimeHost, SourceLocation } from "./types.js";
export declare function builtinTruthy(value: FunValue): boolean;
export declare function callBuiltinValue(value: FunValue, args: FunValue[], loc: SourceLocation): FunValue;
export declare function getBuiltinMember(receiver: FunValue, property: string, loc: SourceLocation): FunValue | undefined;
export declare function installBuiltins(environment: Environment, host: RuntimeHost): void;
