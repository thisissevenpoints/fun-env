import { FunError, ReturnSignal } from "./types.js";
import { funToInteger, funToJson, funToNumber, funToString, isClass, isFunction, isList, isNative, isObject, isRegex, isTime, listValues, makeList } from "./values.js";
function messageOf(error) {
    return error instanceof Error ? error.message : funToString(error);
}
export function builtinTruthy(value) {
    if (isList(value))
        return listValues(value).length > 0;
    return value !== undefined && value !== null && value !== false && value !== 0 && value !== 0n && value !== "";
}
function native(name, fn) {
    return {
        kind: "native",
        name,
        invoke(args, named, loc) {
            try {
                return fn(args, named, loc);
            }
            catch (error) {
                if (error instanceof FunError || error instanceof ReturnSignal)
                    throw error;
                throw new FunError("runtime", messageOf(error), loc, { cause: error });
            }
        },
    };
}
function at(args, named, name, index, fallback) {
    if (named.has(name))
        return named.get(name);
    return index < args.length ? args[index] : fallback;
}
function need(args, named, name, index) {
    const value = at(args, named, name, index);
    if (value === undefined)
        throw new Error(`missing argument: ${name}`);
    return value;
}
function text(value) {
    return funToString(value);
}
function number(value) {
    return funToNumber(value);
}
function integer(value) {
    const result = funToInteger(value);
    if (!Number.isSafeInteger(result))
        throw new Error("integer is out of range");
    return result;
}
function propertyGet(properties, key) {
    const direct = properties.get(key);
    if (direct !== undefined || properties.has(key))
        return direct;
    const folded = key.toLowerCase();
    for (const [name, value] of properties)
        if (name.toLowerCase() === folded)
            return value;
    return undefined;
}
function propertySet(properties, key, value) {
    const folded = key.toLowerCase();
    for (const name of properties.keys())
        if (name.toLowerCase() === folded) {
            properties.set(name, value);
            return;
        }
    properties.set(key, value);
}
function decodeEscapes(value) {
    return value.replace(/\\(n|r|t|b|f|v|a|\\|'|")/g, (_match, escape) => {
        const values = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", a: "\a", "\\": "\\", "'": "'", '"': '"' };
        return values[escape] ?? escape;
    });
}
function typeCode(value) {
    if (value === undefined || value === null)
        return 0;
    if (isList(value))
        return value.isMap ? 2 : 1;
    if (typeof value === "number" || typeof value === "bigint")
        return 3;
    if (isFunction(value) || isNative(value))
        return 4;
    if (isObject(value))
        return 5;
    if (isClass(value))
        return 6;
    if (isTime(value))
        return 7;
    if (typeof value === "string")
        return 8;
    if (isRegex(value))
        return 9;
    if (typeof value === "boolean")
        return 11;
    return 0;
}
function fdValue(text, loc) {
    const value = text.trim();
    if (value === "")
        return null;
    if (value === "null" || value === "nil")
        return null;
    if (value === "true")
        return true;
    if (value === "false")
        return false;
    if (/^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value))
        return Number(value);
    if ((value.startsWith("{") && value.endsWith("}")) || (value.startsWith("[") && value.endsWith("]")))
        return jsonParse(value, loc);
    return value;
}
function fdParse(source, loc) {
    const trimmed = source.trim();
    if (trimmed.startsWith("{") || trimmed.startsWith("["))
        return jsonParse(trimmed, loc);
    const lines = source.split(/\r?\n/).map((line) => line.replace(/\t/g, "  ")).filter((line) => line.trim() !== "" && !line.trimStart().startsWith("#"));
    if (lines.length === 0)
        return makeList([], new Map(), true);
    const block = (start, indent) => {
        const list = lines[start]?.trimStart().startsWith("-") ?? false;
        const items = [];
        const named = new Map();
        let cursor = start;
        while (cursor < lines.length) {
            const line = lines[cursor];
            const width = line.length - line.trimStart().length;
            if (width < indent)
                break;
            if (width > indent)
                throw new Error(`invalid FD indentation at line ${String(cursor + 1)}`);
            const content = line.trim();
            if (list) {
                if (!content.startsWith("-"))
                    throw new Error(`mixed FD list and map at line ${String(cursor + 1)}`);
                const rest = content.slice(1).trim();
                if (rest !== "") {
                    items.push(fdValue(rest, loc));
                    cursor += 1;
                }
                else if (cursor + 1 < lines.length) {
                    const [child, next] = block(cursor + 1, width + 2);
                    items.push(child);
                    cursor = next;
                }
                else {
                    items.push(null);
                    cursor += 1;
                }
            }
            else {
                const match = /^([^:\s]+)\s*(?:\s(.*))?$/.exec(content);
                if (!match)
                    throw new Error(`invalid FD row at line ${String(cursor + 1)}`);
                const key = match[1];
                const rest = match[2]?.trim() ?? "";
                if (rest !== "") {
                    propertySet(named, key, fdValue(rest, loc));
                    cursor += 1;
                }
                else if (cursor + 1 < lines.length) {
                    const nextWidth = lines[cursor + 1].length - lines[cursor + 1].trimStart().length;
                    if (nextWidth > width) {
                        const [child, next] = block(cursor + 1, nextWidth);
                        propertySet(named, key, child);
                        cursor = next;
                    }
                    else {
                        propertySet(named, key, null);
                        cursor += 1;
                    }
                }
                else {
                    propertySet(named, key, null);
                    cursor += 1;
                }
            }
        }
        return [list ? makeList(items) : makeList([], named, true), cursor];
    };
    const firstWidth = lines[0].length - lines[0].trimStart().length;
    return block(0, firstWidth)[0];
}
function fdText(value) {
    if (isList(value)) {
        if (!value.isMap && value.named.size === 0)
            return value.items.map((item) => `- ${funToString(item)}`).join("\n");
        return [...value.named.entries()].map(([key, item]) => `${key} ${funToString(item)}`).join("\n");
    }
    return funToString(value);
}
function callable(value) {
    return isFunction(value) || isNative(value);
}
export function callBuiltinValue(value, args, loc) {
    if (!callable(value))
        throw new FunError("runtime", `${text(value)} is not callable`, loc);
    try {
        return value.invoke(args, new Map(), loc);
    }
    catch (error) {
        if (error instanceof FunError)
            throw error;
        throw new FunError("runtime", messageOf(error), loc, { cause: error });
    }
}
function collection(value) {
    if (isList(value)) {
        return [
            ...[...value.named.entries()].map(([key, item]) => [key, item]),
            ...value.items.map((item, index) => [index, item]),
        ];
    }
    if (typeof value === "string")
        return [...value].map((item, index) => [index, item]);
    if (isObject(value))
        return [...value.properties].map(([key, item]) => [key, item]);
    throw new Error(`expected a collection, got ${text(value)}`);
}
function jsonParse(value, loc, fd = false) {
    try {
        return fd ? fdParse(text(value), loc) : fromjson(JSON.parse(text(value)), loc);
    }
    catch (error) {
        if (error instanceof FunError)
            throw error;
        throw new Error(`invalid JSON: ${messageOf(error)}`);
    }
}
function fromjson(value, loc) {
    if (value === null || typeof value === "string" || typeof value === "boolean")
        return value;
    if (typeof value === "number")
        return value;
    if (Array.isArray(value))
        return makeList(value.map((item) => fromjson(item, loc)));
    if (typeof value === "object" && value !== null) {
        const named = new Map();
        for (const [key, item] of Object.entries(value))
            named.set(key, fromjson(item, loc));
        return makeList([], named, true);
    }
    throw new Error("unsupported JSON value");
}
function jsonText(value, format) {
    const indent = integer(format ?? 0);
    if (indent <= 0)
        return JSON.stringify(funToJson(value));
    return JSON.stringify(funToJson(value), null, Math.min(indent, 16));
}
function typeName(value) {
    if (value === undefined || value === null)
        return "null";
    if (typeof value === "number" || typeof value === "bigint")
        return "number";
    if (typeof value === "boolean")
        return "bool";
    if (typeof value === "string")
        return "string";
    if (isList(value))
        return "list";
    if (isObject(value))
        return "object";
    if (isClass(value))
        return "class";
    if (isFunction(value) || isNative(value))
        return "function";
    if (isTime(value))
        return "time";
    if (isRegex(value))
        return "regex";
    return "unknown";
}
function regex(value, loc) {
    if (isRegex(value)) {
        try {
            return new RegExp(value.source, value.flags);
        }
        catch (error) {
            throw new FunError("runtime", messageOf(error), loc, { cause: error });
        }
    }
    if (typeof value === "string") {
        try {
            return new RegExp(value);
        }
        catch (error) {
            throw new FunError("runtime", messageOf(error), loc, { cause: error });
        }
    }
    throw new Error("expected a string or regex");
}
function matchObject(input, re, match, loc) {
    const state = { input, re, match };
    const properties = new Map();
    const result = { kind: "object", properties };
    const advance = () => {
        re.lastIndex = match ? match.index + Math.max(match[0].length, 1) : 0;
        const found = re.exec(input);
        state.match = found;
        return found ? matchObject(input, re, found, loc) : null;
    };
    if (match)
        match.forEach((group, index) => properties.set(String(index), group ?? null));
    properties.set("value", native("value", (_args, named) => match?.[integer(at([], named, "group", 0, 0))] ?? null));
    properties.set("missed", native("missed", () => match ? input.slice(0, match.index) : ""));
    properties.set("rest", native("rest", () => match ? input.slice(match.index + match[0].length) : ""));
    properties.set("@@", native("@@", () => state.match ? state.match[0] : null));
    properties.set("@", native("@", (args, named) => match?.[integer(at(args, named, "group", 0, 0))] ?? null));
    properties.set("match", native("match", () => advance()));
    return result;
}
function replaceRegex(input, re, replacement, value, loc) {
    if (callable(value))
        return text(callBuiltinValue(value, [matchObject(input, re, replacement, loc)], loc));
    return text(value).replace(/\$(\d+)/g, (_all, index) => replacement[Number(index)] ?? "").replace(/\$0/g, replacement[0]);
}
function stringMethod(receiver, property, loc) {
    const method = (fn) => native(property, fn);
    switch (property) {
        case "length": return [...receiver].length;
        case "type": return method(() => typeCode(receiver));
        case "arg": return method((args, named) => receiver === "host" ? JSON.stringify({ os: process.platform, arch: process.arch }) : process.argv[integer(at(args, named, "index", 0, 0)) + 2] ?? "");
        case "upper": return method(() => receiver.toUpperCase());
        case "lower": return method(() => receiver.toLowerCase());
        case "trim": return method(() => receiver.trim());
        case "subpos": return method((args, named) => receiver.indexOf(text(need(args, named, "sub", 0))));
        case "find": return method((args, named) => receiver.indexOf(text(need(args, named, "sub", 0))));
        case "substr": return method((args, named) => {
            const start = integer(at(args, named, "pos", 0, 0));
            const length = at(args, named, "len", 1);
            if (length === undefined)
                return receiver.slice(start);
            const size = integer(length);
            return receiver.slice(start, size < 0 ? receiver.length + size : start + size);
        });
        case "x": return method((args, named) => {
            const count = integer(at(args, named, "n", 0, 1));
            if (count === -1)
                return [...receiver].reverse().join("");
            if (count === -2)
                return [...receiver].sort().join("");
            return receiver.repeat(Math.max(0, count));
        });
        case "escape": return method(() => decodeEscapes(receiver));
        case "format": return method((args, named) => {
            let index = 0;
            return receiver.replace(/%s|%d|%v/g, (token) => token === "%s" || token === "%v" ? text(args[index++]) : String(integer(args[index++])));
        });
        case "eval": return native("eval", () => { throw new Error("string eval is handled by the evaluator"); });
        case "toregex": return method((args, named) => ({ kind: "regex", source: receiver, flags: text(at(args, named, "options", 0, "")) }));
        case "tonum": return method(() => number(receiver));
        case "tostr": return method(() => receiver);
        case "tobyte": return method((args, named) => {
            const index = integer(at(args, named, "index", 0, 0));
            return receiver.charCodeAt(index);
        });
        case "tochar": return method(() => String.fromCodePoint(integer(receiver)));
        case "totime": return method(() => ({ kind: "time", value: new Date(receiver.includes("T") ? receiver : receiver.replace(" ", "T")) }));
        case "getjson":
        case "fromjson": return method((args, named) => jsonParse(receiver, loc, builtinTruthy(at(args, named, "fd", 0, false))));
        case "tojson": return method((args, named) => builtinTruthy(at(args, named, "fd", 0, false)) ? fdText(receiver) : jsonText(receiver, at(args, named, "format", 0, 0)));
        case "match": return method((args, named) => {
            const pattern = regex(need(args, named, "pattern", 0), loc);
            const action = at(args, named, "action", 1);
            if (pattern.global) {
                const values = [];
                let found;
                while ((found = pattern.exec(receiver)) !== null) {
                    if (found[0] === "")
                        pattern.lastIndex++;
                    values.push(action ? replaceRegex(receiver, pattern, found, action, loc) : found[0]);
                }
                return makeList(values);
            }
            const found = pattern.exec(receiver);
            if (!found)
                return null;
            return action ? replaceRegex(receiver, pattern, found, action, loc) : matchObject(receiver, pattern, found, loc);
        });
        case "replace": return method((args, named) => {
            const search = need(args, named, "search", 0);
            const replacement = need(args, named, "replacement", 1);
            if (isRegex(search) || text(search).startsWith("/")) {
                const re = regex(search, loc);
                const global = new RegExp(re.source, re.global ? re.flags : `${re.flags}g`);
                return receiver.replace(re, (...matches) => {
                    const hasGroups = typeof matches[matches.length - 1] === "object";
                    const captureCount = matches.length - 2 - (hasGroups ? 1 : 0);
                    const exec = Object.assign(Array.from(matches.slice(0, captureCount + 1)), { index: Number(matches[matches.length - 2 - (hasGroups ? 1 : 0)]), input: receiver, groups: undefined });
                    return replaceRegex(receiver, re, exec, replacement, loc);
                });
            }
            const searchText = text(search);
            if (!searchText)
                return receiver;
            return receiver.split(searchText).join(text(replacement));
        });
        case "split": return method((args, named) => makeList(receiver.split(regex(need(args, named, "pattern", 0), loc))));
        default: return undefined;
    }
}
function numberMethod(receiver, property, loc) {
    const method = (fn) => native(property, fn);
    switch (property) {
        case "tostr": return method((args, named) => text(at(args, named, "format", 0, receiver)));
        case "type": return method(() => typeCode(receiver));
        case "arg": return method(() => process.argv[integer(receiver) + 2] ?? "");
        case "tonum": return method(() => receiver);
        case "tochar": return method(() => String.fromCodePoint(receiver));
        case "tobyte": return method(() => receiver);
        case "abs": return method(() => Math.abs(receiver));
        case "exp": return method(() => Math.exp(receiver));
        case "log": return method(() => Math.log(receiver));
        case "sin": return method(() => Math.sin(receiver));
        case "cos": return method(() => Math.cos(receiver));
        case "tan": return method(() => Math.tan(receiver));
        case "atan": return method(() => Math.atan(receiver));
        case "asin": return method(() => Math.asin(receiver));
        case "acos": return method(() => Math.acos(receiver));
        case "sqrt": return method(() => Math.sqrt(receiver));
        case "floor": return method(() => Math.floor(receiver));
        case "ceil": return method(() => Math.ceil(receiver));
        case "round": return method((args, named) => {
            const digits = integer(at(args, named, "digits", 0, 0));
            const scale = 10 ** digits;
            return Math.round(receiver * scale) / scale;
        });
        case "random": return method((args, named) => {
            // Fun accepts an optional seed; the portable runtime uses Math.random.
            void at(args, named, "seed", 0);
            return Math.random() * receiver;
        });
        case "time": return method((args, named) => {
            const mode = integer(at(args, named, "mode", 0, 1));
            if (mode === 0) {
                const now = new Date();
                return { kind: "time", value: new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours(), now.getMinutes(), now.getSeconds()) };
            }
            return { kind: "time", value: new Date(receiver) };
        });
        default: return undefined;
    }
}
function listMethod(receiver, property, loc) {
    const method = (fn) => native(property, fn);
    switch (property) {
        case "@count":
        case "count":
        case "length": return listValues(receiver).length;
        case "type": return method(() => typeCode(receiver));
        case "@add":
        case "add": return method((args) => {
            receiver.items.push(...args);
            return receiver;
        });
        case "@clone":
        case "clone": return method(() => makeList([...receiver.items], new Map(receiver.named), receiver.isMap));
        case "@has":
        case "has": return method((args, named) => {
            const key = need(args, named, "key", 0);
            if (receiver.isMap || typeof key === "string")
                return propertyGet(receiver.named, funToString(key)) !== undefined;
            return receiver.items[integer(key)] !== undefined;
        });
        case "@each":
        case "each": return method((args, named) => {
            const fn = need(args, named, "fun", 0);
            const entries = collection(receiver);
            if (builtinTruthy(at(args, named, "reverse", 1, false)))
                entries.reverse();
            for (const [key, value] of entries)
                callBuiltinValue(fn, [value, key ?? null], loc);
            return receiver;
        });
        case "@tojson":
        case "tojson": return method((args, named) => builtinTruthy(at(args, named, "fd", 0, false)) ? fdText(receiver) : builtinTruthy(at(args, named, "json", 0, false)) ? jsonText(receiver, at(args, named, "format", 0, 0)) : funToString(receiver));
        case "getjson":
        case "fromjson": return method((args, named) => jsonParse(funToString(receiver), loc, builtinTruthy(at(args, named, "fd", 0, false))));
        default: return undefined;
    }
}
function timeMethod(receiver, property) {
    if (property === "type")
        return native(property, () => typeCode(receiver));
    switch (property) {
        case "format": return native(property, (args, named) => {
            const pad = (value, size = 2) => String(value).padStart(size, "0");
            const format = text(at(args, named, "format", 0, "yyyy-mm-dd hh:nn:ss"));
            const values = {
                yyyy: String(receiver.value.getFullYear()), yy: pad(receiver.value.getFullYear() % 100),
                MM: pad(receiver.value.getMonth() + 1), mm: pad(receiver.value.getMonth() + 1), dd: pad(receiver.value.getDate()),
                hh: pad(receiver.value.getHours()), nn: pad(receiver.value.getMinutes()), ss: pad(receiver.value.getSeconds()), zzz: pad(receiver.value.getMilliseconds(), 3),
            };
            return format.replace(/yyyy|yy|MM|mm|dd|hh|nn|ss|zzz/g, (token) => values[token]);
        });
        case "time": return native(property, () => receiver.value.getTime());
        default: return undefined;
    }
}
function regexMethod(receiver, property, loc) {
    const re = regex(receiver, loc);
    if (property === "match")
        return native(property, (args, named) => {
            const input = text(need(args, named, "string", 0));
            const action = at(args, named, "action", 1);
            if (re.global) {
                const output = [];
                let found;
                while ((found = re.exec(input)) !== null) {
                    if (found[0] === "")
                        re.lastIndex++;
                    output.push(action ? replaceRegex(input, re, found, action, loc) : found[0]);
                }
                return makeList(output);
            }
            const found = re.exec(input);
            if (!found)
                return null;
            return action ? replaceRegex(input, re, found, action, loc) : matchObject(input, re, found, loc);
        });
    if (property === "replace")
        return native(property, (args, named) => {
            const input = text(need(args, named, "string", 0));
            const replacement = need(args, named, "replacement", 1);
            const flags = re.global ? re.flags : `${re.flags}g`;
            const global = new RegExp(re.source, flags);
            return input.replace(global, (...matches) => {
                const hasGroups = typeof matches[matches.length - 1] === "object";
                const captureCount = matches.length - 2 - (hasGroups ? 1 : 0);
                const exec = Object.assign(Array.from(matches.slice(0, captureCount + 1)), { index: Number(matches[matches.length - 2 - (hasGroups ? 1 : 0)]), input, groups: undefined });
                return replaceRegex(input, global, exec, replacement, loc);
            });
        });
    if (property === "source")
        return receiver.source;
    if (property === "flags")
        return receiver.flags;
    return undefined;
}
export function getBuiltinMember(receiver, property, loc) {
    const folded = property.toLowerCase();
    if (typeof receiver === "string")
        return stringMethod(receiver, folded, loc);
    if (typeof receiver === "number" || typeof receiver === "bigint")
        return numberMethod(Number(receiver), folded, loc);
    if (typeof receiver === "boolean") {
        if (folded === "type")
            return native(folded, () => typeCode(receiver));
        if (folded === "tostr")
            return native(folded, () => text(receiver));
        if (folded === "tonum")
            return native(folded, () => Number(receiver));
        return undefined;
    }
    if (isList(receiver)) {
        const named = propertyGet(receiver.named, folded);
        if (named !== undefined)
            return named;
        return listMethod(receiver, folded, loc);
    }
    if (isTime(receiver))
        return timeMethod(receiver, folded);
    if (isRegex(receiver)) {
        if (folded === "type")
            return native(folded, () => typeCode(receiver));
        return regexMethod(receiver, folded, loc);
    }
    if (isObject(receiver)) {
        if (folded === "type")
            return native(folded, () => typeCode(receiver));
        if (folded === "tojson")
            return native(folded, (args, named) => builtinTruthy(at(args, named, "json", 0, false)) ? jsonText(receiver, at(args, named, "format", 0, 0)) : funToString(receiver));
        return undefined;
    }
    if (isClass(receiver)) {
        if (folded === "type")
            return native(folded, () => typeCode(receiver));
        return undefined;
    }
    return undefined;
}
function installGlobal(environment, name, fn) {
    environment.declare(name, native(name, fn));
}
export function installBuiltins(environment, host) {
    environment.declare("@", null);
    environment.declare("result", null);
    environment.declare("@@", native("last error", () => ""));
    installGlobal(environment, "type", (args) => typeName(need(args, new Map(), "value", 0)));
    installGlobal(environment, "of", (args) => typeName(need(args, new Map(), "value", 0)));
    installGlobal(environment, "len", (args, named) => {
        const value = need(args, named, "value", 0);
        if (typeof value === "string")
            return value.length;
        if (isList(value))
            return listValues(value).length;
        if (isObject(value))
            return value.properties.size;
        throw new Error("len expects a string or collection");
    });
    installGlobal(environment, "assert", (args, named) => {
        const condition = need(args, named, "condition", 0);
        if (!builtinTruthy(condition))
            throw new Error(text(at(args, named, "message", 1, "assertion failed")));
        return condition;
    });
    installGlobal(environment, "save", (args, named) => {
        const path = text(need(args, named, "path", 0));
        const value = need(args, named, "value", 1);
        host.writeFile(path, text(value));
        return value;
    });
    installGlobal(environment, "load", (args, named) => host.readFile(text(need(args, named, "path", 0))));
    installGlobal(environment, "fromjson", (args, named, loc) => jsonParse(need(args, named, "json", 0), loc));
    installGlobal(environment, "tojson", (args, named) => builtinTruthy(at(args, named, "json", 0, false)) ? jsonText(need(args, named, "value", 0), at(args, named, "format", 0, 0)) : funToString(need(args, named, "value", 0)));
    installGlobal(environment, "tostr", (args, named) => text(need(args, named, "value", 0)));
    installGlobal(environment, "tonum", (args, named) => number(need(args, named, "value", 0)));
    installGlobal(environment, "tochar", (args, named) => String.fromCodePoint(integer(need(args, named, "value", 0))));
    installGlobal(environment, "tobyte", (args, named) => text(need(args, named, "value", 0)).charCodeAt(0));
    installGlobal(environment, "totime", (args, named) => ({ kind: "time", value: new Date(text(need(args, named, "value", 0)).replace(" ", "T")) }));
    installGlobal(environment, "map", (args, named, loc) => {
        const fn = need(args, named, "fn", 0);
        const values = need(args, named, "list", 1);
        return makeList(collection(values).map(([, value]) => callBuiltinValue(fn, [value], loc)));
    });
    installGlobal(environment, "filter", (args, named, loc) => {
        const values = need(args, named, "list", 0);
        const fn = need(args, named, "predicate", 1);
        const initial = at(args, named, "initial", 2);
        const output = isList(initial) ? initial : makeList();
        for (const [key, value] of collection(values)) {
            if (builtinTruthy(callBuiltinValue(fn, [value, key ?? null], loc))) {
                if (typeof key === "string")
                    output.named.set(key, value);
                else
                    output.items.push(value);
            }
        }
        return output;
    });
    installGlobal(environment, "find", (args, named, loc) => {
        const values = need(args, named, "list", 0);
        const fn = need(args, named, "predicate", 1);
        for (const [, value] of collection(values))
            if (builtinTruthy(callBuiltinValue(fn, [value], loc)))
                return value;
        return null;
    });
    installGlobal(environment, "compose", (args, named, loc) => {
        const functions = need(args, named, "functions", 0);
        const initial = at(args, named, "initial", 1);
        let value = initial;
        for (const [, fn] of collection(functions).reverse())
            value = callBuiltinValue(fn, [value], loc);
        return value;
    });
    installGlobal(environment, "partial", (args, named) => {
        const fn = need(args, named, "fn", 0);
        if (!isFunction(fn))
            throw new Error("partial expects a user function");
        const values = at(args, named, "args", 1, makeList());
        const bound = isList(values) ? listValues(values) : [values];
        const boundNamed = new Map(named);
        boundNamed.delete("fn");
        boundNamed.delete("args");
        return {
            kind: "function",
            name: fn.name,
            params: fn.params.slice(bound.length),
            closure: fn.closure,
            invoke(callArgs, callNamed, loc) {
                return fn.invoke([...bound, ...callArgs], new Map([...boundNamed, ...callNamed]), loc);
            },
        };
    });
    const unaryMath = [
        ["abs", Math.abs], ["sqrt", Math.sqrt], ["exp", Math.exp], ["log", Math.log],
        ["sin", Math.sin], ["cos", Math.cos], ["tan", Math.tan], ["atan", Math.atan],
        ["asin", Math.asin], ["acos", Math.acos], ["floor", Math.floor], ["ceil", Math.ceil],
    ];
    for (const [name, fn] of unaryMath)
        installGlobal(environment, name, (args, named) => fn(number(need(args, named, "value", 0))));
    installGlobal(environment, "pow", (args, named) => number(need(args, named, "base", 0)) ** number(need(args, named, "exponent", 1)));
    installGlobal(environment, "max", (args, named) => Math.max(...args.map(number)));
    installGlobal(environment, "min", (args, named) => Math.min(...args.map(number)));
    installGlobal(environment, "round", (args, named) => {
        const value = number(need(args, named, "value", 0));
        const digits = integer(at(args, named, "digits", 0, 0));
        const scale = 10 ** digits;
        return Math.round(value * scale) / scale;
    });
    installGlobal(environment, "pi", () => Math.PI);
    installGlobal(environment, "e", () => Math.E);
    installGlobal(environment, "phi", () => (1 + Math.sqrt(5)) / 2);
    installGlobal(environment, "log2", (args, named) => Math.log2(number(need(args, named, "value", 0))));
    installGlobal(environment, "log10", (args, named) => Math.log10(number(need(args, named, "value", 0))));
    installGlobal(environment, "random", () => Math.random());
    installGlobal(environment, "randomize", () => { Math.random(); return null; });
    installGlobal(environment, "randomint", (args, named) => Math.floor(Math.random() * number(need(args, named, "max", 0))));
}
