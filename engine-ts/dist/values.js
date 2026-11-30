export function isList(value) {
    return typeof value === "object" && value !== null && "kind" in value && value.kind === "list";
}
export function isObject(value) {
    return typeof value === "object" && value !== null && "kind" in value && value.kind === "object";
}
export function isClass(value) {
    return typeof value === "object" && value !== null && "kind" in value && value.kind === "class";
}
export function isFunction(value) {
    return typeof value === "object" && value !== null && "kind" in value && value.kind === "function";
}
export function isNative(value) {
    return typeof value === "object" && value !== null && "kind" in value && value.kind === "native";
}
export function isTime(value) {
    return typeof value === "object" && value !== null && "kind" in value && value.kind === "time";
}
export function isRegex(value) {
    return typeof value === "object" && value !== null && "kind" in value && value.kind === "regex";
}
export function makeList(items = [], named = new Map(), isMap = false) {
    return { kind: "list", items, named, isMap };
}
export function listValues(value) {
    return [...value.named.values(), ...value.items];
}
export function listEntries(value) {
    return [...value.named.entries(), ...value.items.entries()];
}
export function funTruthy(value) {
    if (value === undefined || value === null || value === false || value === 0 || value === "" || (typeof value === "bigint" && value === 0n))
        return false;
    return true;
}
export function funToNumber(value) {
    if (value === undefined || value === null || value === "")
        return 0;
    if (typeof value === "number")
        return value;
    if (typeof value === "bigint")
        return Number(value);
    if (typeof value === "boolean")
        return value ? 1 : 0;
    if (typeof value === "string") {
        const trimmed = value.trim();
        if (trimmed === "")
            return 0;
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed))
            throw new Error(`无法把 ${JSON.stringify(value)} 转为数字`);
        return parsed;
    }
    throw new Error(`无法把 ${funToString(value)} 转为数字`);
}
export function funToInteger(value) {
    return Math.trunc(funToNumber(value));
}
export function funEquals(left, right) {
    if (left === undefined || left === null)
        return right === undefined || right === null || right === 0 || right === 0n || right === false || right === "";
    if (right === undefined || right === null)
        return left === 0 || left === 0n || left === false || left === "";
    if (typeof left === "number" || typeof left === "bigint") {
        if (typeof right === "number" || typeof right === "bigint")
            return Number(left) === Number(right);
        if (typeof right === "string")
            return Number(left) === Number(right);
    }
    if (typeof left === "string" && (typeof right === "number" || typeof right === "bigint"))
        return Number(left) === Number(right);
    if (typeof left !== typeof right)
        return false;
    if (isTime(left) && isTime(right))
        return left.value.getTime() === right.value.getTime();
    if (isRegex(left) && isRegex(right))
        return left.source === right.source && left.flags === right.flags;
    if (isList(left) && isList(right)) {
        const a = listValues(left);
        const b = listValues(right);
        return a.length === b.length && a.every((value, index) => funEquals(value, b[index]));
    }
    return left === right;
}
function collectionText(value) {
    return typeof value === "string" ? JSON.stringify(value) : funToString(value);
}
export function funToString(value) {
    if (value === undefined || value === null)
        return "";
    if (typeof value === "string")
        return value;
    if (typeof value === "number") {
        if (Number.isNaN(value))
            return "NaN";
        if (value === Infinity)
            return "Inf";
        if (value === -Infinity)
            return "-Inf";
        if (Number.isInteger(value))
            return String(value);
        return Number(value.toPrecision(15)).toString();
    }
    if (typeof value === "bigint")
        return String(value);
    if (typeof value === "boolean")
        return value ? "True" : "False";
    if (isTime(value)) {
        const date = value.value;
        const hour = date.getHours();
        const hour12 = hour % 12 || 12;
        return `${String(date.getFullYear())}年${String(date.getMonth() + 1)}月${String(date.getDate())}日 ${String(hour12)}:${String(date.getMinutes()).padStart(2, "0")}:${String(date.getSeconds()).padStart(2, "0")} ${hour < 12 ? "上午" : "下午"}`;
    }
    if (isRegex(value))
        return `/${value.source}/${value.flags}`;
    if (isList(value)) {
        if (value.isMap || value.named.size > 0) {
            const entries = [...value.named.entries()].map(([key, item]) => `${key}:${collectionText(item)}`);
            entries.push(...value.items.map(collectionText));
            return `[${entries.join(",")}]`;
        }
        return `[${value.items.map(collectionText).join(",")}]`;
    }
    if (isObject(value))
        return JSON.stringify(Object.fromEntries([...value.properties].map(([key, item]) => [key, funToJson(item)])));
    if (isClass(value))
        return value.name;
    if (isFunction(value) || isNative(value))
        return value.name ?? "<function>";
    return String(value);
}
export function funToJson(value) {
    if (value === undefined || value === null)
        return null;
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
        return value;
    if (typeof value === "bigint")
        return Number(value);
    if (isTime(value))
        return funToString(value);
    if (isRegex(value))
        return funToString(value);
    if (isList(value)) {
        if (value.isMap || value.named.size > 0)
            return Object.fromEntries(listEntries(value).map(([key, item]) => [String(key), funToJson(item)]));
        return value.items.map(funToJson);
    }
    if (isObject(value))
        return Object.fromEntries([...value.properties].map(([key, item]) => [key, funToJson(item)]));
    return funToString(value);
}
