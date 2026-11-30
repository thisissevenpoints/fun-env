import { FunError, } from "./types.js";
const COMPARISONS = new Set(["=", "!=", "<>", "<", "<=", ">", ">=", "in", "=~", "!~"]);
const ASSIGNMENTS = new Set(["+=", "-=", "*=", "/=", "&="]);
const OVERRIDES = new Set([".+", ".-", ".*", "./", ".\\", ".%", ".^", ".!", ".=", ".<", ".>", ".&", ".~", ".?", ".|", ".#"]);
const BINDING_POWER = {
    "+=": 5, "-=": 5, "*=": 5, "/=": 5, "&=": 5,
    or: 10, xor: 10,
    and: 20,
    "=": 30, "!=": 30, "<>": 30, "<": 30, "<=": 30, ">": 30, ">=": 30, in: 30, "=~": 30, "!~": 30,
    "&": 40,
    "+": 50, "-": 50,
    // Fun gives all override operators one precedence level, above '^'.
    ".+": 90, ".-": 90, ".*": 90, "./": 90, ".\\": 90, ".%": 90, ".^": 90,
    ".!": 90, ".=": 90, ".<": 90, ".>": 90, ".&": 90, ".~": 90, ".?": 90, ".|": 90, ".#": 90,
    "<<": 60, ">>": 60, "bit and": 60, "bit or": 60, "bit xor": 60,
    "*": 70, "/": 70, div: 70, mod: 70,
    "|": 45,
    "^": 80,
};
const RESERVED = new Set([
    "var", "if", "elsif", "else", "end", "then", "case", "when", "is", "do", "while", "for", "in", "step",
    "to", "loop", "try", "except", "finally", "fun", "class", "return", "raise", "exit", "next", "use", "as",
    "new", "and", "or", "xor", "not", "bit", "div", "mod",
]);
class Parser {
    tokens;
    filename;
    index = 0;
    eof;
    constructor(tokens, filename) {
        this.tokens = tokens;
        this.filename = filename;
        this.eof = tokens[tokens.length - 1]?.type === "eof"
            ? tokens[tokens.length - 1]
            : { type: "eof", value: "", raw: "", loc: { line: 1, column: 1, offset: 0 } };
    }
    parse() {
        const body = [];
        while (!this.checkType("eof")) {
            body.push(this.parseStatement());
        }
        return { kind: "program", body, filename: this.filename };
    }
    current() {
        return this.tokens[this.index] ?? this.eof;
    }
    peek(offset = 1) {
        return this.tokens[this.index + offset] ?? this.eof;
    }
    checkKeyword(value) {
        return this.current().type === "identifier" && this.current().value === value;
    }
    takeKeyword(value) {
        if (!this.checkKeyword(value))
            return false;
        this.index += 1;
        return true;
    }
    check(value) {
        return this.current().value === value;
    }
    checkType(type) {
        return this.current().type === type;
    }
    take(value) {
        if (!this.check(value))
            return false;
        this.index += 1;
        return true;
    }
    fail(message, loc = this.current().loc) {
        throw new FunError("parse", `${this.filename}:${loc.line}:${loc.column}: ${message}`, loc);
    }
    expect(value, message) {
        if (!this.check(value))
            this.fail(message ?? `expected '${value}'`);
        return this.tokens[this.index++];
    }
    expectType(type, message) {
        if (!this.checkType(type))
            this.fail(message);
        return this.tokens[this.index++];
    }
    expectIdentifier(message = "expected a name") {
        return this.expectType("identifier", message);
    }
    parseStatement() {
        let statement;
        if (this.checkKeyword("var"))
            statement = this.parseVariable();
        else if (this.checkKeyword("use"))
            statement = this.parseUse();
        else if (this.checkKeyword("if"))
            statement = this.parseIf();
        else if (this.checkKeyword("case"))
            statement = this.parseCase();
        else if (this.checkKeyword("while"))
            statement = this.parseWhile();
        else if (this.checkKeyword("for"))
            statement = this.parseFor();
        else if (this.checkKeyword("loop"))
            statement = this.parseLoop();
        else if (this.checkKeyword("try"))
            statement = this.parseTry();
        else if (this.checkKeyword("fun"))
            statement = this.parseFunctionDeclaration();
        else if (this.checkKeyword("class"))
            statement = this.parseClass();
        else if (this.current().type === "identifier" && ["return", "raise", "exit", "next"].includes(this.current().value))
            statement = this.parseJump();
        else if (this.current().type === "operator" && ["?.", "?:", "?,", "?"].includes(this.current().value))
            statement = this.parseOutput();
        else {
            const expression = this.parseStatementExpression();
            statement = { kind: "expression", expression, loc: expression.loc };
        }
        this.take(";");
        return statement;
    }
    parseStatementExpression() {
        const start = this.index;
        const left = this.parseExpression(31);
        if (this.check("=") && this.isLValue(left)) {
            this.index += 1;
            const value = this.parseExpression();
            return { kind: "assignment", target: left, operator: "=", value, loc: left.loc };
        }
        this.index = start;
        return this.parseExpression();
    }
    parseBlock(stops) {
        const body = [];
        while (!this.checkType("eof") && !(this.current().type === "identifier" && stops.has(this.current().value)) && !(this.current().value === "}" && stops.has("}"))) {
            if (this.check("}"))
                this.fail("unexpected '}'");
            body.push(this.parseStatement());
        }
        return body;
    }
    parseBraceBody() {
        this.expect("{");
        const body = this.parseBlock(new Set(["}"]));
        this.expect("}", "expected '}' to close block");
        return body;
    }
    parseVariable() {
        const loc = this.expect("var").loc;
        const name = this.expectIdentifier("expected a variable name").value;
        if (this.check("(")) {
            const params = this.parseParams();
            this.expect("=", "expected '=' after function-style variable declaration");
            const expression = this.parseExpression();
            return {
                kind: "variable",
                name,
                value: { kind: "function", name, params, body: [{ kind: "expression", expression, loc: expression.loc }], loc },
                loc,
            };
        }
        let value;
        if (this.take("="))
            value = this.parseExpression();
        return { kind: "variable", name, ...(value !== undefined ? { value } : {}), loc };
    }
    parseUse() {
        const loc = this.expect("use").loc;
        const path = this.expectType("string", "expected a module path string").value;
        let alias;
        if (this.take("as"))
            alias = this.expectIdentifier("expected a module alias").value;
        return { kind: "use", path, ...(alias !== undefined ? { alias } : {}), loc };
    }
    parseOutput() {
        const token = this.tokens[this.index++];
        const punctuation = token.value === "?" ? "" : token.value.slice(1);
        const expression = this.parseExpression();
        return { kind: "output", punctuation, expression, loc: token.loc };
    }
    parseJump() {
        const token = this.tokens[this.index++];
        const jump = token.value;
        let value;
        if (jump === "exit" || jump === "next") {
            if (this.take("when"))
                value = this.parseExpression();
        }
        else if (!this.checkType("eof") && !this.check(";") && !this.statementBoundary()) {
            value = this.parseExpression();
        }
        return { kind: "jump", jump, ...(value !== undefined ? { value } : {}), loc: token.loc };
    }
    statementBoundary() {
        return (this.current().type === "identifier" && ["end", "else", "elsif", "except", "finally", "when"].includes(this.current().value)) || this.current().value === "}";
    }
    parseIf() {
        const loc = this.expect("if").loc;
        const branches = [];
        let condition = this.parseExpression();
        let parsed = this.parseIfBody();
        branches.push({ condition, body: parsed.body });
        while (this.take("elsif")) {
            condition = this.parseExpression();
            parsed = this.parseIfBody();
            branches.push({ condition, body: parsed.body });
        }
        let elseBody;
        if (this.take("else")) {
            elseBody = this.check("{") ? this.parseBraceBody() : this.parseBlock(new Set(["end"]));
        }
        if (!parsed.braced) {
            this.expect("end", "expected 'end if'");
            this.expect("if", "expected 'if' after 'end'");
        }
        else if (this.checkKeyword("end")) {
            this.expect("end");
            this.expect("if", "expected 'if' after 'end'");
        }
        return { kind: "if", branches, ...(elseBody !== undefined ? { elseBody } : {}), loc };
    }
    parseIfBody() {
        if (!this.take("then")) {
            if (!this.check("{"))
                this.fail("expected 'then' or '{' after condition");
            return { body: this.parseBraceBody(), braced: true };
        }
        if (this.take("{"))
            return { body: this.parseBraceBody(), braced: true };
        return { body: this.parseBlock(new Set(["elsif", "else", "end"])), braced: false };
    }
    parseCase() {
        const loc = this.expect("case").loc;
        const value = this.parseExpression();
        this.expect("is", "expected 'is' after case value");
        const branches = [];
        let elseBody;
        while (this.take("when")) {
            const condition = this.parseExpression();
            this.expect("do", "expected 'do' after when condition");
            branches.push({ condition, body: this.parseBlock(new Set(["when", "else", "end"])) });
        }
        if (branches.length === 0 && !this.check("else"))
            this.fail("case requires at least one 'when' branch");
        if (this.take("else"))
            elseBody = this.parseBlock(new Set(["end"]));
        this.expect("end", "expected 'end case'");
        this.expect("case", "expected 'case' after 'end'");
        return { kind: "case", value, branches, ...(elseBody !== undefined ? { elseBody } : {}), loc };
    }
    parseWhile() {
        const loc = this.expect("while").loc;
        const condition = this.parseExpression();
        let body;
        if (this.check("{"))
            body = this.parseBraceBody();
        else {
            if (!this.take("do") && !this.take("loop"))
                this.fail("expected 'do', 'loop' or '{'");
            body = this.parseBlock(new Set(["end"]));
            this.expect("end", "expected 'end do' or 'end loop'");
            if (!this.take("do") && !this.take("loop"))
                this.fail("expected 'do' or 'loop' after 'end'");
        }
        return { kind: "while", condition, body, loc };
    }
    parseFor() {
        const loc = this.expect("for").loc;
        const variables = [this.expectIdentifier("expected a loop variable").value];
        if (this.take(":"))
            variables.push(this.expectIdentifier("expected a value variable").value);
        if (this.take(","))
            variables.push(this.expectIdentifier("expected an index variable").value);
        if (variables.length > 1 && !this.check("in"))
            this.fail("expected 'in' after loop variables");
        if (this.take("in")) {
            const iterable = this.parseExpression();
            const body = this.parseLoopBody();
            return { kind: "for", mode: "in", variables, iterable, body, loc };
        }
        this.expect("=", "expected '=' or 'in' after loop variable");
        const from = this.parseExpression();
        this.expect("to", "expected 'to' in numeric for loop");
        const to = this.parseExpression();
        let step;
        if (this.take("step"))
            step = this.parseExpression();
        const body = this.parseLoopBody();
        return { kind: "for", mode: "numeric", variables, from, to, ...(step !== undefined ? { step } : {}), body, loc };
    }
    parseLoopBody() {
        if (this.check("{"))
            return this.parseBraceBody();
        if (!this.take("do") && !this.take("loop"))
            this.fail("expected 'do', 'loop' or '{'");
        const body = this.parseBlock(new Set(["end"]));
        this.expect("end", "expected 'end do' or 'end loop'");
        if (!this.take("do") && !this.take("loop"))
            this.fail("expected 'do' or 'loop' after 'end'");
        return body;
    }
    parseLoop() {
        const loc = this.expect("loop").loc;
        const body = this.parseBlock(new Set(["end"]));
        this.expect("end", "expected 'end loop'");
        this.expect("loop", "expected 'loop' after 'end'");
        return { kind: "loop", body, loc };
    }
    parseTry() {
        const loc = this.expect("try").loc;
        const body = this.parseBlock(new Set(["except", "finally", "end"]));
        let exceptBody;
        let finallyBody;
        if (this.take("except"))
            exceptBody = this.parseBlock(new Set(["finally", "end"]));
        if (this.take("finally"))
            finallyBody = this.parseBlock(new Set(["end"]));
        this.expect("end", "expected 'end try'");
        this.expect("try", "expected 'try' after 'end'");
        return { kind: "try", body, ...(exceptBody !== undefined ? { exceptBody } : {}), ...(finallyBody !== undefined ? { finallyBody } : {}), loc };
    }
    parseParams() {
        this.expect("(", "expected parameter list");
        const params = [];
        if (!this.check(")")) {
            do {
                params.push(this.expectIdentifier("expected a parameter name").value);
                if (!this.take(","))
                    break;
            } while (!this.check(")"));
        }
        this.expect(")", "expected ')' after parameters");
        return params;
    }
    parseFunctionDeclaration() {
        const loc = this.expect("fun").loc;
        const name = this.expectIdentifier("expected a function name").value;
        const params = this.parseParams();
        let body;
        if (this.check("{"))
            body = this.parseBraceBody();
        else {
            body = this.parseBlock(new Set(["end"]));
            this.expect("end", "expected 'end fun'");
            this.expect("fun", "expected 'fun' after 'end'");
        }
        return { kind: "function", name, params, body, loc };
    }
    parseClass() {
        const loc = this.expect("class").loc;
        const name = this.expectIdentifier("expected a class name").value;
        let base;
        if (this.take("="))
            base = this.parseClassBase();
        const params = this.parseParams();
        let body;
        if (this.check("{"))
            body = this.parseBraceBody();
        else {
            body = this.parseBlock(new Set(["end"]));
            this.expect("end", "expected 'end class'");
            this.expect("class", "expected 'class' after 'end'");
        }
        return { kind: "class", name, ...(base !== undefined ? { base } : {}), params, body, loc };
    }
    parseClassBase() {
        let base = this.parsePrimary();
        while (true) {
            if (this.take("?.")) {
                const property = this.parseMemberProperty();
                base = { kind: "member", object: base, property, optional: true, loc: base.loc };
            }
            else if (this.take(".")) {
                const property = this.parseMemberProperty();
                base = { kind: "member", object: base, property, loc: base.loc };
            }
            else
                break;
        }
        return base;
    }
    parseMemberProperty() {
        if (this.checkType("identifier") || this.checkType("string"))
            return this.tokens[this.index++].value;
        this.fail("expected a member name or string");
    }
    parseExpression(minBindingPower = 0) {
        let left = this.parseUnary();
        left = this.parsePostfix(left);
        if (left.kind === "identifier" && this.take("->")) {
            const body = this.parseExpression();
            return {
                kind: "function",
                params: [left.name],
                body: [{ kind: "expression", expression: body, loc: body.loc }],
                loc: left.loc,
            };
        }
        while (true) {
            const operator = this.currentOperator();
            if (!operator)
                break;
            const bindingPower = BINDING_POWER[operator];
            if (bindingPower === undefined || bindingPower <= minBindingPower)
                break;
            const operatorLoc = this.current().loc;
            if (operator.startsWith("bit ") || (this.current().value === "." && OVERRIDES.has(operator)))
                this.index += 2;
            else
                this.index += 1;
            if (ASSIGNMENTS.has(operator)) {
                if (!this.isLValue(left))
                    this.fail("invalid assignment target", operatorLoc);
                const value = this.parseExpression(bindingPower);
                const assignment = { kind: "assignment", target: left, operator, value, loc: left.loc };
                left = assignment;
                continue;
            }
            // Pipelines and override operators bind to a prefix value on the right;
            // ordinary arithmetic to their left still follows Fun's precedence table.
            const right = this.parseExpression(bindingPower + (ASSIGNMENTS.has(operator) ? 0 : 1));
            const binary = { kind: "binary", operator, left, right, loc: left.loc };
            left = binary;
        }
        return left;
    }
    currentOperator() {
        const token = this.current();
        if (token.type === "identifier") {
            if (token.value === "div" || token.value === "mod" || token.value === "and" || token.value === "or" || token.value === "xor" || token.value === "in") {
                return token.value;
            }
            if (token.value === "bit") {
                const next = this.peek();
                if (next.value === "not" || next.value === "and" || next.value === "or" || next.value === "xor") {
                    return `bit ${next.value}`;
                }
            }
            return undefined;
        }
        if (token.type !== "operator")
            return undefined;
        if (token.value === "." && this.peek().type === "operator" && OVERRIDES.has(`.${this.peek().value}`)) {
            return `.${this.peek().value}`;
        }
        return BINDING_POWER[token.value] === undefined ? undefined : token.value;
    }
    isLValue(expression) {
        return expression.kind === "identifier" || expression.kind === "member" || expression.kind === "index";
    }
    parseUnary() {
        const token = this.current();
        if ((token.type === "operator" && (token.value === "+" || token.value === "-"))) {
            this.index += 1;
            return { kind: "unary", operator: token.value, argument: this.parseUnary(), loc: token.loc };
        }
        if (token.type === "identifier" && token.value === "not") {
            this.index += 1;
            return { kind: "unary", operator: "not", argument: this.parseExpression(25), loc: token.loc };
        }
        if (token.type === "identifier" && token.value === "bit" && this.peek().value === "not") {
            this.index += 2;
            return { kind: "unary", operator: "bit not", argument: this.parseExpression(65), loc: token.loc };
        }
        return this.parsePrimary();
    }
    parsePrimary() {
        const token = this.current();
        if (token.type === "number") {
            this.index += 1;
            const value = Number(token.value);
            return { kind: "literal", value, loc: token.loc };
        }
        if (token.type === "string") {
            this.index += 1;
            if (token.raw.startsWith("$")) {
                let flags = "";
                const next = this.current();
                if (next.type === "identifier" && next.loc.offset === token.loc.offset + token.raw.length && /^[gimsux]+$/.test(next.value)) {
                    flags = next.value;
                    this.index += 1;
                }
                return { kind: "regex", source: token.value, flags, loc: token.loc };
            }
            return { kind: "literal", value: token.value, loc: token.loc };
        }
        if (token.type === "time") {
            this.index += 1;
            return { kind: "time", text: token.value, loc: token.loc };
        }
        if (token.type === "regex") {
            this.index += 1;
            const delimiter = token.raw[0];
            let end = token.raw.length - 1;
            while (end > 1 && /[gimsux]/.test(token.raw[end]))
                end -= 1;
            const expression = {
                kind: "regex",
                source: token.raw.slice(1, end),
                flags: token.raw.slice(end + 1),
                loc: token.loc,
            };
            if (delimiter !== "/" && delimiter !== "%")
                this.fail("invalid regex literal", token.loc);
            return expression;
        }
        if (token.value === "true" || token.value === "false" || token.value === "null" || token.value === "nil") {
            this.index += 1;
            const value = token.value === "true" ? true : token.value === "false" ? false : null;
            return { kind: "literal", value, loc: token.loc };
        }
        if (token.value === "var") {
            this.index += 1;
            const name = this.expectIdentifier("expected a name after 'var'");
            return { kind: "var-reference", name: name.value, loc: token.loc };
        }
        if (token.value === "fun")
            return this.parseFunctionExpression();
        if (token.value === "new") {
            const loc = this.tokens[this.index++].loc;
            if (!this.check("["))
                this.fail("expected an array after 'new'");
            return { kind: "unary", operator: "new", argument: this.parseArray(loc), loc };
        }
        if (token.value === "[")
            return this.parseArray(token.loc);
        if (token.value === "{")
            return { kind: "function", params: [], body: this.parseBraceBody(), loc: token.loc };
        if (token.value === "(") {
            if (this.parenthesizedParamsAhead()) {
                const loc = token.loc;
                const params = this.parseParams();
                if (this.take("->")) {
                    const body = this.parseExpression();
                    return { kind: "function", params, body: [{ kind: "expression", expression: body, loc: body.loc }], loc };
                }
                return { kind: "function", params, body: this.parseBraceBody(), loc };
            }
            this.index += 1;
            const expression = this.parseExpression();
            this.expect(")", "expected ')' after expression");
            return expression;
        }
        if (token.type === "identifier" && !RESERVED.has(token.value)) {
            this.index += 1;
            const identifier = { kind: "identifier", name: token.value, loc: token.loc };
            return identifier;
        }
        if (token.type === "eof")
            this.fail("expected an expression");
        this.fail(`unexpected token '${token.raw || token.value}' in expression`, token.loc);
    }
    parenthesizedParamsAhead() {
        return this.parenthesizedFollowedBy(["{", "->"]);
    }
    parenthesizedFollowedBy(values) {
        if (!this.check("("))
            return false;
        let depth = 0;
        for (let cursor = this.index; cursor < this.tokens.length; cursor += 1) {
            const value = this.tokens[cursor].value;
            if (this.tokens[cursor].type === "punctuation" && value === "(")
                depth += 1;
            else if (this.tokens[cursor].type === "punctuation" && value === ")") {
                depth -= 1;
                if (depth === 0) {
                    const next = this.tokens[cursor + 1]?.value;
                    return next !== undefined && values.includes(next);
                }
            }
        }
        return false;
    }
    parseFunctionExpression() {
        const loc = this.expect("fun").loc;
        let name;
        if (this.checkType("identifier") && this.peek().value === "(")
            name = this.tokens[this.index++].value;
        if (this.parenthesizedFollowedBy(["{"])) {
            const params = this.parseParams();
            return { kind: "function", ...(name !== undefined ? { name } : {}), params, body: this.parseBraceBody(), loc };
        }
        // Without a block, `fun name(args)` is Fun's curried call form.  The
        // existing call/function AST represents this without a new node type.
        this.expect("(", "expected parameter list or function call");
        const args = this.parseArguments();
        const callee = name !== undefined
            ? { kind: "identifier", name, loc }
            : { kind: "function", params: [], body: [], loc };
        return { kind: "call", callee, args, loc };
    }
    parsePostfix(initial) {
        let expression = initial;
        while (true) {
            if (this.take("?.")) {
                if (expression.kind === "identifier" || expression.kind === "member" || expression.kind === "index")
                    expression.optional = true;
                const property = this.parseMemberProperty();
                expression = { kind: "member", object: expression, property, optional: true, loc: expression.loc };
                continue;
            }
            if (this.check(".") && this.peek().type === "operator" && OVERRIDES.has(`.${this.peek().value}`))
                break;
            if (this.take(".")) {
                if (this.check("[")) {
                    this.index += 1;
                    const memberIndex = this.parseExpression();
                    this.expect("]", "expected ']' after index");
                    expression = { kind: "index", object: expression, index: memberIndex, forced: true, loc: expression.loc };
                }
                else {
                    const property = this.parseMemberProperty();
                    expression = { kind: "member", object: expression, property, loc: expression.loc };
                }
                continue;
            }
            if (this.check("?") && this.peek().value === "[") {
                this.index += 2;
                const memberIndex = this.parseExpression();
                this.expect("]", "expected ']' after optional index");
                expression = { kind: "index", object: expression, index: memberIndex, optional: true, loc: expression.loc };
                continue;
            }
            if (this.take("[")) {
                const memberIndex = this.parseExpression();
                this.expect("]", "expected ']' after index");
                expression = { kind: "index", object: expression, index: memberIndex, loc: expression.loc };
                continue;
            }
            if (this.take("(")) {
                const args = this.parseArguments();
                expression = { kind: "call", callee: expression, args, loc: expression.loc };
                continue;
            }
            if (this.take("?")) {
                if (expression.kind === "identifier")
                    expression.optional = true;
                else if (expression.kind === "member" || expression.kind === "index")
                    expression.optional = true;
                else
                    this.fail("optional marker must follow a name, member, or index", this.tokens[this.index - 1].loc);
                continue;
            }
            break;
        }
        return expression;
    }
    parseArguments() {
        const args = [];
        if (!this.check(")")) {
            do {
                const loc = this.current().loc;
                if (this.checkType("identifier") && this.peek().value === ":") {
                    const name = this.tokens[this.index].value;
                    this.index += 2;
                    args.push({ name, value: this.parseExpression(), loc });
                }
                else if (this.check("var")) {
                    this.index += 1;
                    const name = this.expectIdentifier("expected a referenced argument name");
                    args.push({ byReference: true, value: { kind: "identifier", name: name.value, loc: name.loc }, loc });
                }
                else {
                    args.push({ value: this.parseExpression(), loc });
                }
                if (!this.take(","))
                    break;
            } while (!this.check(")"));
        }
        this.expect(")", "expected ')' after arguments");
        return args;
    }
    parseArray(loc) {
        this.expect("[");
        const items = [];
        if (!this.check("]")) {
            do {
                if (this.checkType("identifier") || this.checkType("string")) {
                    if (this.peek().value === ":") {
                        const key = this.tokens[this.index++].value;
                        this.index += 1;
                        items.push({ key, value: this.parseExpression() });
                    }
                    else {
                        items.push({ value: this.parseExpression() });
                    }
                }
                else {
                    items.push({ value: this.parseExpression() });
                }
                if (!this.take(","))
                    break;
            } while (!this.check("]"));
        }
        this.expect("]", "expected ']' after array");
        return { kind: "array", items, loc };
    }
}
export function parse(tokens, filename = "<input>") {
    if (!Array.isArray(tokens))
        throw new FunError("parse", `${filename}: expected a token array`, { line: 1, column: 1, offset: 0 });
    const normalized = tokens.length > 0 && tokens[tokens.length - 1].type === "eof"
        ? tokens
        : [...tokens, { type: "eof", value: "", raw: "", loc: { line: 1, column: 1, offset: 0 } }];
    return new Parser(normalized, filename).parse();
}
