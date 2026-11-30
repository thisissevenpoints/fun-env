import type { FunValue } from "./types.js";
export declare class Environment {
    readonly parent?: Environment | undefined;
    private readonly values;
    constructor(parent?: Environment | undefined);
    declare(name: string, value: FunValue): void;
    hasOwn(name: string): boolean;
    has(name: string): boolean;
    get(name: string): FunValue;
    assign(name: string, value: FunValue): void;
    entries(): Array<[string, FunValue]>;
}
