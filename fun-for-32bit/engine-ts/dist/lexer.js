import { FunError } from "./types.js";
const MULTI_OPERATORS = [
    "?.", "?:", "?,", "->", "+=", "-=", "*=", "/=", "&=", "<<", ">>", "<=", ">=", "!=", "<>", "=~", "!~",
    ".+", ".-", ".*", "./", ".\\", ".%", ".^", ".!", ".=", ".<", ".>", ".&", ".~", ".?", ".|", ".#",
];
const SINGLE_OPERATORS = new Set("+-*/\\^&|!~=<>()[]{}.,:;?%");
const REGEX_FLAGS = new Set("gimsux");
const PREFIX_WORDS_BEFORE_REGEX = new Set([
    "return", "raise", "when", "in", "and", "or", "xor", "not", "bit", "to", "step", "is", "as", "if", "elsif", "while", "case",
]);
export function tokenize(source, filename = "<input>") {
    const tokens = [];
    let index = 0;
    let line = 1;
    let column = 1;
    const location = () => ({ line, column, offset: index });
    const fail = (message, at) => {
        throw new FunError("parse", `${filename}:${at.line}:${at.column}: ${message}`, at);
    };
    const advance = (count = 1) => {
        for (let n = 0; n < count; n += 1) {
            const char = source[index];
            if (char === "\r") {
                if (source[index + 1] === "\n")
                    index += 1;
                index += 1;
                line += 1;
                column = 1;
            }
            else if (char === "\n") {
                index += 1;
                line += 1;
                column = 1;
            }
            else {
                index += 1;
                column += 1;
            }
        }
    };
    const codePointAt = (offset) => {
        const first = source.charCodeAt(offset);
        if (first >= 0xd800 && first <= 0xdbff) {
            const second = source.charCodeAt(offset + 1);
            if (second >= 0xdc00 && second <= 0xdfff)
                return source.slice(offset, offset + 2);
        }
        return source[offset] ?? "";
    };
    const emit = (type, value, raw, loc) => {
        tokens.push({ type, value, raw, loc });
    };
    const readQuoted = (quote, start) => {
        const loc = location();
        advance(); // opening quote
        let value = "";
        while (index < source.length) {
            const char = source[index];
            if (char === quote) {
                if (source[index + 1] === quote) {
                    value += quote;
                    advance(2);
                    continue;
                }
                advance();
                return { value, raw: source.slice(start, index), loc };
            }
            value += char;
            advance();
        }
        return fail("unterminated string", loc);
    };
    const previous = () => tokens[tokens.length - 1];
    const canStartRegex = () => {
        const token = previous();
        if (!token || token.type === "eof")
            return true;
        if (token.type === "punctuation")
            return !["]", "}", ")"].includes(token.value);
        if (token.type === "operator")
            return true;
        if (token.type === "identifier")
            return PREFIX_WORDS_BEFORE_REGEX.has(token.value);
        return false;
    };
    const readRegex = (delimiter, start) => {
        if (!canStartRegex())
            return undefined;
        const loc = location();
        let cursor = start + 1;
        while (cursor < source.length && source[cursor] !== delimiter) {
            if (/\s/u.test(source[cursor]))
                return undefined;
            cursor += 1;
        }
        if (cursor >= source.length || cursor === start + 1)
            return undefined;
        cursor += 1;
        while (cursor < source.length && REGEX_FLAGS.has(source[cursor]))
            cursor += 1;
        const raw = source.slice(start, cursor);
        emit("regex", raw, raw, loc);
        advance(cursor - start);
        return tokens[tokens.length - 1];
    };
    const isNameStart = (char) => char === "_" || char === "$" || char === "@" || /[\p{L}]/u.test(char);
    const isNamePart = (char) => isNameStart(char) || /[\p{N}]/u.test(char);
    if (source.charCodeAt(0) === 0xfeff)
        advance();
    while (index < source.length) {
        const char = source[index];
        if (/\s/u.test(char)) {
            advance();
            continue;
        }
        if (char === "#" && source[index + 1] === "*") {
            const loc = location();
            advance(2);
            let closed = false;
            while (index < source.length) {
                // Fun's documented terminator is '#'.  Also accept '#*' so paired
                // block comments written as #* ... *# round-trip naturally.
                if (source[index] === "#") {
                    advance(source[index + 1] === "*" ? 2 : 1);
                    closed = true;
                    break;
                }
                advance();
            }
            if (!closed)
                fail("unterminated block comment", loc);
            continue;
        }
        if (char === "#" || (char === "/" && source[index + 1] === "/")) {
            while (index < source.length && source[index] !== "\r" && source[index] !== "\n")
                advance();
            continue;
        }
        const loc = location();
        if (char === "/" || char === "%") {
            const regex = readRegex(char, index);
            if (regex)
                continue;
        }
        if (char === "'" || char === '"' || char === "`") {
            const literal = readQuoted(char, index);
            emit("string", literal.value, literal.raw, literal.loc);
            continue;
        }
        if (char === "@" && ["'", '"', "`"].includes(source[index + 1] ?? "")) {
            const quote = source[index + 1];
            const start = index;
            advance();
            const literal = readQuoted(quote, index);
            const raw = source.slice(start, index);
            emit("time", literal.value, raw, loc);
            continue;
        }
        if (char === "$" && ["'", '"', "`"].includes(source[index + 1] ?? "")) {
            const quote = source[index + 1];
            const start = index;
            advance();
            const literal = readQuoted(quote, index);
            emit("string", literal.value, source.slice(start, index), loc);
            continue;
        }
        if (/[0-9]/.test(char)) {
            const start = index;
            if (char === "0" && /[xXbB]/.test(source[index + 1] ?? "")) {
                const binary = /[bB]/.test(source[index + 1]);
                advance(2);
                const digitStart = index;
                while (index < source.length && (binary ? /[01]/ : /[0-9a-fA-F]/).test(source[index]))
                    advance();
                if (index === digitStart)
                    fail("expected digits after numeric prefix", loc);
            }
            else {
                while (index < source.length && /[0-9]/.test(source[index]))
                    advance();
                if (source[index] === "." && /[0-9]/.test(source[index + 1] ?? "")) {
                    advance();
                    while (index < source.length && /[0-9]/.test(source[index]))
                        advance();
                }
                if (/[eE]/.test(source[index] ?? "")) {
                    advance();
                    if (/[+-]/.test(source[index] ?? ""))
                        advance();
                    const exponentStart = index;
                    while (index < source.length && /[0-9]/.test(source[index]))
                        advance();
                    if (index === exponentStart)
                        fail("expected exponent digits", loc);
                }
            }
            const raw = source.slice(start, index);
            emit("number", raw, raw, loc);
            continue;
        }
        if (isNameStart(char)) {
            const start = index;
            advance(codePointAt(index).length);
            while (index < source.length) {
                const next = codePointAt(index);
                if (!isNamePart(next))
                    break;
                advance(next.length);
            }
            const raw = source.slice(start, index);
            emit("identifier", raw, raw, loc);
            continue;
        }
        const operator = MULTI_OPERATORS.find((candidate) => source.startsWith(candidate, index));
        if (operator) {
            emit("operator", operator, operator, loc);
            advance(operator.length);
            continue;
        }
        if (SINGLE_OPERATORS.has(char)) {
            const type = "()[]{}.,:;".includes(char) ? "punctuation" : "operator";
            emit(type, char, char, loc);
            advance();
            continue;
        }
        fail(`unexpected character ${JSON.stringify(char)}`, loc);
    }
    tokens.push({ type: "eof", value: "", raw: "", loc: location() });
    return tokens;
}
