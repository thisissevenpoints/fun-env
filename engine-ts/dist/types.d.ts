import type { Environment } from "./environment.js";
export interface SourceLocation {
    line: number;
    column: number;
    offset: number;
}
export type TokenType = "identifier" | "number" | "string" | "regex" | "time" | "operator" | "punctuation" | "eof";
export interface Token {
    type: TokenType;
    value: string;
    raw: string;
    loc: SourceLocation;
}
export interface Program {
    kind: "program";
    body: Statement[];
    filename: string;
}
export type Statement = VariableDeclaration | ExpressionStatement | OutputStatement | JumpStatement | UseStatement | IfStatement | CaseStatement | WhileStatement | ForStatement | LoopStatement | TryStatement | FunctionDeclaration | ClassDeclaration;
export interface VariableDeclaration {
    kind: "variable";
    name: string;
    params?: string[];
    value?: Expression;
    loc: SourceLocation;
}
export interface ExpressionStatement {
    kind: "expression";
    expression: Expression;
    loc: SourceLocation;
}
export interface OutputStatement {
    kind: "output";
    punctuation: "." | "," | ":" | "";
    expression: Expression;
    loc: SourceLocation;
}
export interface JumpStatement {
    kind: "jump";
    jump: "return" | "raise" | "exit" | "next";
    value?: Expression;
    loc: SourceLocation;
}
export interface UseStatement {
    kind: "use";
    path: string;
    alias?: string;
    loc: SourceLocation;
}
export interface IfBranch {
    condition: Expression;
    body: Statement[];
}
export interface IfStatement {
    kind: "if";
    branches: IfBranch[];
    elseBody?: Statement[];
    loc: SourceLocation;
}
export interface CaseBranch {
    condition: Expression;
    body: Statement[];
}
export interface CaseStatement {
    kind: "case";
    value: Expression;
    branches: CaseBranch[];
    elseBody?: Statement[];
    loc: SourceLocation;
}
export interface WhileStatement {
    kind: "while";
    condition: Expression;
    body: Statement[];
    loc: SourceLocation;
}
export interface ForStatement {
    kind: "for";
    mode: "numeric" | "in";
    keyVariable?: string;
    variables: string[];
    from?: Expression;
    to?: Expression;
    step?: Expression;
    iterable?: Expression;
    body: Statement[];
    loc: SourceLocation;
}
export interface LoopStatement {
    kind: "loop";
    body: Statement[];
    loc: SourceLocation;
}
export interface TryStatement {
    kind: "try";
    body: Statement[];
    exceptBody?: Statement[];
    finallyBody?: Statement[];
    loc: SourceLocation;
}
export interface FunctionDeclaration {
    kind: "function";
    name: string;
    params: string[];
    body: Statement[];
    loc: SourceLocation;
}
export interface ClassDeclaration {
    kind: "class";
    name: string;
    base?: Expression;
    params: string[];
    body: Statement[];
    loc: SourceLocation;
}
export type Expression = LiteralExpression | TimeExpression | RegexExpression | IdentifierExpression | VarReferenceExpression | ArrayExpression | UnaryExpression | BinaryExpression | AssignmentExpression | CallExpression | MemberExpression | IndexExpression | FunctionExpression;
export interface LiteralExpression {
    kind: "literal";
    value: string | number | boolean | null;
    loc: SourceLocation;
}
export interface TimeExpression {
    kind: "time";
    text: string;
    loc: SourceLocation;
}
export interface RegexExpression {
    kind: "regex";
    source: string;
    flags: string;
    loc: SourceLocation;
}
export interface IdentifierExpression {
    kind: "identifier";
    name: string;
    optional?: boolean;
    loc: SourceLocation;
}
export interface VarReferenceExpression {
    kind: "var-reference";
    name: string;
    loc: SourceLocation;
}
export interface ArrayItem {
    key?: string;
    value: Expression;
}
export interface ArrayExpression {
    kind: "array";
    items: ArrayItem[];
    loc: SourceLocation;
}
export interface UnaryExpression {
    kind: "unary";
    operator: string;
    argument: Expression;
    loc: SourceLocation;
}
export interface BinaryExpression {
    kind: "binary";
    operator: string;
    left: Expression;
    right: Expression;
    loc: SourceLocation;
}
export type LValue = IdentifierExpression | MemberExpression | IndexExpression;
export interface AssignmentExpression {
    kind: "assignment";
    target: LValue;
    operator: string;
    value: Expression;
    loc: SourceLocation;
}
export interface CallArgument {
    name?: string;
    value: Expression;
    byReference?: boolean;
    loc: SourceLocation;
}
export interface CallExpression {
    kind: "call";
    callee: Expression;
    args: CallArgument[];
    loc: SourceLocation;
}
export interface MemberExpression {
    kind: "member";
    object: Expression;
    property: string;
    optional?: boolean;
    loc: SourceLocation;
}
export interface IndexExpression {
    kind: "index";
    object: Expression;
    index: Expression;
    optional?: boolean;
    forced?: boolean;
    loc: SourceLocation;
}
export interface FunctionExpression {
    kind: "function";
    name?: string;
    params: string[];
    body: Statement[];
    loc: SourceLocation;
}
export interface RuntimeHost {
    print(text: string): void;
    error(text: string): void;
    readFile(path: string): string;
    writeFile(path: string, text: string): void;
}
export interface FunList {
    kind: "list";
    items: FunValue[];
    named: Map<string, FunValue>;
    isMap?: boolean;
}
export interface FunObject {
    kind: "object";
    properties: Map<string, FunValue>;
    classValue?: FunClass;
}
export interface FunClass {
    kind: "class";
    name: string;
    base?: FunClass;
    params: string[];
    body: Statement[];
    closure: Environment;
}
export interface FunFunction {
    kind: "function";
    name?: string;
    params: string[];
    body?: Statement[];
    closure: Environment;
    lastResult?: FunValue;
    invoke(args: FunValue[], named: Map<string, FunValue>, loc: SourceLocation): FunValue;
}
export interface FunNative {
    kind: "native";
    name: string;
    invoke(args: FunValue[], named: Map<string, FunValue>, loc: SourceLocation): FunValue;
}
export interface FunTime {
    kind: "time";
    value: Date;
}
export interface FunRegex {
    kind: "regex";
    source: string;
    flags: string;
}
export type FunValue = null | boolean | number | string | bigint | FunList | FunObject | FunClass | FunFunction | FunNative | FunTime | FunRegex | undefined;
export declare class FunError extends Error {
    readonly kind: "parse" | "runtime";
    readonly loc?: SourceLocation;
    constructor(kind: "parse" | "runtime", message: string, loc?: SourceLocation, options?: ErrorOptions);
}
export declare class ReturnSignal {
    readonly value: FunValue;
    constructor(value: FunValue);
}
export declare class ExitSignal {
}
export declare class NextSignal {
}
