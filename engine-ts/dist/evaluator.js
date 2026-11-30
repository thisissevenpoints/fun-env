import { resolve, dirname } from "node:path";
import { Environment } from "./environment.js";
import { ExitSignal, FunError, NextSignal, ReturnSignal } from "./types.js";
import { funEquals, funToInteger, funToNumber, funToString, isClass, isFunction, isList, isNative, isObject, isRegex, isTime, listValues, makeList, } from "./values.js";
import { builtinTruthy, getBuiltinMember } from "./builtins.js";
import { tokenize } from "./lexer.js";
import { parse } from "./parser.js";
class RaisedError {
    value;
    loc;
    constructor(value, loc) {
        this.value = value;
        this.loc = loc;
    }
}
const argumentReferences = new WeakMap();
const argumentReceivers = new WeakMap();
const baseViews = new WeakMap();
const baseViewTargets = new WeakMap();
const objectClassMethods = new WeakMap();
const activeContexts = [];
function errorMessage(error) {
    if (error instanceof RaisedError)
        return funToString(error.value);
    return error instanceof Error ? error.message : String(error);
}
function runtimeError(message, loc, cause) {
    return new FunError("runtime", message, loc, cause === undefined ? undefined : { cause });
}
function preserveError(error, loc) {
    if (error instanceof FunError) {
        if (error.loc)
            throw error;
        throw runtimeError(error.message, loc, error);
    }
    if (isControl(error) || error instanceof RaisedError)
        throw error;
}
function isControl(error) {
    return error instanceof ReturnSignal || error instanceof ExitSignal || error instanceof NextSignal;
}
function owner(environment, name) {
    let current = environment;
    while (current) {
        if (current.hasOwn(name))
            return current;
        current = current.parent;
    }
    return undefined;
}
function contains(environment, target) {
    let current = environment;
    while (current) {
        if (current === target)
            return true;
        current = current.parent;
    }
    return false;
}
function nearestFrame(context, environment) {
    for (let index = context.frames.length - 1; index >= 0; index--) {
        if (contains(environment, context.frames[index].environment))
            return context.frames[index];
    }
    return undefined;
}
function instanceEnvironment(environment) {
    let current = environment;
    while (current) {
        const value = current.get("this");
        if (isObject(value))
            return current;
        current = current.parent;
    }
    return undefined;
}
function instanceObject(environment) {
    const value = instanceEnvironment(environment)?.get("this");
    if (!isObject(value))
        return undefined;
    return baseViewTargets.get(value) ?? value;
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
function lookup(environment, name) {
    const binding = owner(environment, name);
    if (binding)
        return binding.get(name);
    const instance = instanceObject(environment);
    if (instance)
        return propertyGet(instance.properties, name);
    return undefined;
}
function setResultAliases(binding, value) {
    if (binding.hasOwn("result"))
        binding.declare("result", value);
    if (binding.hasOwn("@"))
        binding.declare("@", value);
}
function assignIdentifier(environment, name, value, context, explicit) {
    const binding = owner(environment, name);
    if (binding) {
        const frame = nearestFrame(context, environment);
        if (frame && binding === frame.environment && frame.references.has(name)) {
            frame.references.get(name).set(value);
        }
        else {
            binding.declare(name, value);
            if (binding.hasOwn("result") && binding.hasOwn("@"))
                setResultAliases(binding, value);
        }
        if (explicit && frame && binding === frame.environment && (name === "result" || name === "@"))
            frame.explicitResult = true;
        return;
    }
    const instance = instanceObject(environment);
    if (instance) {
        propertySet(instance.properties, name, value);
        return;
    }
    let root = environment;
    while (root.parent)
        root = root.parent;
    root.declare(name, value);
    if (explicit && (name === "result" || name === "@")) {
        const frame = nearestFrame(context, environment);
        if (frame && root === frame.environment)
            frame.explicitResult = true;
    }
}
function implicitResult(environment, value, context) {
    const binding = owner(environment, "@");
    if (binding?.hasOwn("result")) {
        setResultAliases(binding, value);
        const frame = nearestFrame(context, environment);
        if (frame && binding === frame.environment)
            frame.touchedResult = true;
    }
}
function fail(message, loc) {
    throw runtimeError(message, loc);
}
function makeFunction(params, body, closure, name, context, loc) {
    let functionClosure = closure;
    let result;
    if (name) {
        functionClosure = new Environment(closure);
        result = {
            kind: "function", name, params, body, closure: functionClosure,
            invoke(args, named, callLoc) { return invokeFunction(result, args, named, callLoc, body, context); },
        };
        functionClosure.declare(name, result);
    }
    else {
        result = {
            kind: "function", params, body, closure,
            invoke(args, named, callLoc) { return invokeFunction(result, args, named, callLoc, body, context); },
        };
    }
    void loc;
    return result;
}
function invokeFunction(fn, args, named, loc, body, context) {
    const environment = new Environment(fn.closure);
    const receiver = argumentReceivers.get(args);
    const instance = receiver ?? (isObject(environment.get("this")) ? environment.get("this") : undefined);
    if (instance) {
        environment.declare("this", instance);
        if (!isObject(environment.get("base")))
            environment.declare("base", baseView(instance));
    }
    const initialResult = fn.lastResult ?? null;
    environment.declare("result", initialResult);
    environment.declare("@", initialResult);
    const frame = { environment, explicitResult: false, touchedResult: false, references: new Map() };
    const references = argumentReferences.get(args) ?? [];
    let positional = 0;
    const supplied = new Set();
    for (let index = 0; index < fn.params.length; index++) {
        const param = fn.params[index];
        let value = null;
        if (named.has(param)) {
            value = named.get(param);
            supplied.add(param);
        }
        else if (positional < args.length) {
            value = args[positional];
            if (references[positional]) {
                const target = references[positional];
                frame.references.set(param, target);
                value = target.get();
            }
            positional++;
        }
        environment.declare(param, value);
    }
    for (const name of named.keys())
        if (!fn.params.includes(name))
            fail(`unknown or duplicate argument: ${name}`, loc);
    context.frames.push(frame);
    let output;
    try {
        executeStatements(body, environment, context);
        output = frame.explicitResult || frame.touchedResult ? environment.get("result") : initialResult;
    }
    catch (error) {
        if (error instanceof ReturnSignal)
            output = error.value;
        else if (error instanceof ExitSignal)
            output = environment.get("result");
        else
            throw error;
    }
    finally {
        context.frames.pop();
    }
    fn.lastResult = output;
    return output;
}
function callValue(value, args, named, loc, receiver, references = []) {
    if (isClass(value))
        return constructClass(value, args, named, loc, references, activeContexts[activeContexts.length - 1]);
    if (!isFunction(value) && !isNative(value))
        fail(`${funToString(value)} is not callable`, loc);
    if (references.length)
        argumentReferences.set(args, references);
    if (receiver)
        argumentReceivers.set(args, receiver);
    try {
        return value.invoke(args, named, loc);
    }
    catch (error) {
        preserveError(error, loc);
        throw runtimeError(errorMessage(error), loc, error);
    }
    finally {
        argumentReferences.delete(args);
        argumentReceivers.delete(args);
    }
}
function storeClassMethod(object, cls, name, value) {
    const folded = name.toLowerCase();
    let classes = objectClassMethods.get(object);
    if (!classes)
        objectClassMethods.set(object, classes = new Map());
    let methods = classes.get(cls);
    if (!methods)
        classes.set(cls, methods = new Map());
    methods.set(folded, value);
    propertySet(object.properties, folded, value);
}
function classMethod(object, name) {
    const target = baseViewTargets.get(object) ?? object;
    const folded = name.toLowerCase();
    let current = object.classValue;
    while (current) {
        const value = objectClassMethods.get(target)?.get(current)?.get(folded) ?? lookup(current.closure, folded);
        if (value !== undefined)
            return value;
        current = current.base;
    }
    return undefined;
}
function baseViewFor(object, base) {
    const view = { kind: "object", properties: new Map(), classValue: base };
    baseViews.set(view, view);
    baseViewTargets.set(view, object);
    return view;
}
function baseView(object) {
    const existing = baseViews.get(object);
    if (existing)
        return existing;
    const view = { kind: "object", properties: new Map(), classValue: object.classValue?.base };
    baseViews.set(object, view);
    baseViewTargets.set(view, object);
    return view;
}
function memberValue(receiver, property, loc) {
    if ((receiver === null || receiver === undefined) && property.toLowerCase() === "type")
        return { kind: "native", name: "type", invoke: () => 0 };
    if (receiver === null || receiver === undefined)
        fail(`cannot read ${property} from nil`, loc);
    if (isObject(receiver)) {
        if (baseViews.has(receiver)) {
            const method = classMethod(receiver, property);
            if (method !== undefined)
                return method;
            return propertyGet(baseViewTargets.get(receiver)?.properties ?? new Map(), property) ?? null;
        }
        const own = propertyGet(receiver.properties, property);
        if (own !== undefined)
            return own;
        const method = classMethod(receiver, property);
        if (method !== undefined)
            return method;
        return null;
    }
    if (isClass(receiver))
        return lookup(receiver.closure, property) ?? null;
    const value = getBuiltinMember(receiver, property.toLowerCase(), loc);
    return value === undefined ? null : value;
}
function normalizeIndex(value, length, loc) {
    const index = funToInteger(value);
    if (!Number.isSafeInteger(index))
        fail("index must be an integer", loc);
    const normalized = index < 0 ? length + index : index;
    if (normalized < 0 || normalized >= length)
        fail(`index out of range: ${index}`, loc);
    return normalized;
}
function indexValue(receiver, index, loc, forced = false) {
    if (receiver === null || receiver === undefined)
        fail("cannot index nil", loc);
    if (isList(receiver)) {
        if (receiver.isMap || typeof index === "string") {
            if (typeof index === "string" && !forced && /^-?\d+$/.test(index))
                return null;
            return propertyGet(receiver.named, funToString(index)) ?? null;
        }
        return receiver.items[normalizeIndex(index, receiver.items.length, loc)] ?? null;
    }
    if (typeof receiver === "string") {
        const characters = [...receiver];
        return characters[normalizeIndex(index, characters.length, loc)];
    }
    if (isObject(receiver))
        return memberValue(receiver, funToString(index), loc);
    if (isRegex(receiver)) {
        const key = funToInteger(index);
        const match = new RegExp(receiver.source, receiver.flags).exec(funToString(receiver));
        return match?.[key] ?? null;
    }
    fail(`cannot index ${funToString(receiver)}`, loc);
}
function setMember(receiver, property, value, loc) {
    if (isList(receiver)) {
        propertySet(receiver.named, property, value);
        return;
    }
    if (!isObject(receiver))
        fail("member assignment requires an object", loc);
    const target = baseViewTargets.get(receiver) ?? receiver;
    propertySet(target.properties, property, value);
}
function setIndex(receiver, index, value, loc) {
    if (isList(receiver)) {
        if (receiver.isMap || typeof index === "string") {
            propertySet(receiver.named, funToString(index), value);
            return;
        }
        receiver.items[normalizeIndex(index, receiver.items.length, loc)] = value;
        return;
    }
    if (isObject(receiver)) {
        setMember(receiver, funToString(index), value, loc);
        return;
    }
    fail(`index assignment is not supported for ${funToString(receiver)}`, loc);
}
function readTarget(target, environment, context) {
    if (target.kind === "identifier")
        return lookup(environment, target.name);
    const receiver = evaluateExpression(target.object, environment, context);
    return target.kind === "member"
        ? memberValue(receiver, target.property, target.loc)
        : indexValue(receiver, evaluateExpression(target.index, environment, context), target.loc, target.forced);
}
function referenceTarget(target, environment, context) {
    if (target.kind === "identifier" || target.kind === "var-reference") {
        const name = target.name;
        return {
            get: () => lookup(environment, name),
            set: (value) => assignIdentifier(environment, name, value, context, true),
        };
    }
    return {
        get: () => readTarget(target, environment, context),
        set: (value) => {
            const receiver = evaluateExpression(target.object, environment, context);
            if (target.kind === "member")
                setMember(receiver, target.property, value, target.loc);
            else
                setIndex(receiver, evaluateExpression(target.index, environment, context), value, target.loc);
        },
    };
}
function writeTarget(target, value, environment, context) {
    if (target.kind === "identifier") {
        assignIdentifier(environment, target.name, value, context, true);
        return;
    }
    const receiver = evaluateExpression(target.object, environment, context);
    if (target.kind === "member")
        setMember(receiver, target.property, value, target.loc);
    else
        setIndex(receiver, evaluateExpression(target.index, environment, context), value, target.loc);
}
function makeClass(declaration, environment, context) {
    let base;
    if (declaration.base) {
        const value = evaluateExpression(declaration.base, environment, context);
        if (!isClass(value))
            fail(`base of ${declaration.name} is not a class`, declaration.loc);
        base = value;
    }
    const value = { kind: "class", name: declaration.name, base, params: declaration.params, body: declaration.body, closure: environment };
    environment.declare(declaration.name, value);
    return value;
}
function constructClass(cls, args, named, loc, references, context) {
    const object = { kind: "object", properties: new Map(), classValue: cls };
    const chain = [];
    let current = cls;
    while (current) {
        chain.unshift(current);
        current = current.base;
    }
    let consumed = 0;
    const supplied = new Set();
    for (const item of chain) {
        const environment = new Environment(item.closure);
        environment.declare("this", object);
        environment.declare("base", baseViewFor(object, item.base));
        environment.declare("result", null);
        environment.declare("@", null);
        environment.declare("__class__", item);
        const frame = { environment, explicitResult: false, touchedResult: false, references: new Map() };
        for (const param of item.params) {
            let value = null;
            if (named.has(param)) {
                value = named.get(param);
                supplied.add(param);
            }
            else if (consumed < args.length) {
                value = args[consumed];
                const reference = references[consumed++];
                if (reference) {
                    frame.references.set(param, reference);
                    value = reference.get();
                }
            }
            environment.declare(param, value);
        }
        if (item === cls) {
            for (const name of named.keys())
                if (!item.params.includes(name) && !chain.some((base) => base.params.includes(name)))
                    fail(`unknown argument: ${name}`, loc);
        }
        context.frames.push(frame);
        try {
            executeStatements(item.body, environment, context);
        }
        catch (error) {
            if (error instanceof ReturnSignal || error instanceof ExitSignal) {
                // Constructor return/exit ends construction successfully.
                break;
            }
            throw error;
        }
        finally {
            context.frames.pop();
        }
        void supplied;
    }
    if (consumed < args.length)
        fail(`too many arguments for ${cls.name}`, loc);
    return object;
}
function hoist(body, environment, context) {
    const cls = environment.hasOwn("__class__") ? environment.get("__class__") : undefined;
    const instance = isObject(environment.get("this")) ? environment.get("this") : undefined;
    const declare = (name, value) => {
        if (isClass(cls) && isObject(instance)) {
            storeClassMethod(instance, cls, name, value);
            environment.declare(name, value);
        }
        else
            environment.declare(name, value);
    };
    for (const statement of body) {
        if (statement.kind === "function") {
            const fn = makeFunction(statement.params, statement.body, environment, statement.name, context, statement.loc);
            declare(statement.name, fn);
        }
    }
    for (const statement of body)
        if (statement.kind === "class")
            makeClass(statement, environment, context);
}
function executeStatements(body, environment, context) {
    hoist(body, environment, context);
    let value = null;
    for (const statement of body)
        value = executeStatement(statement, environment, context);
    return value;
}
function executeStatement(statement, environment, context) {
    try {
        switch (statement.kind) {
            case "variable": {
                let value = null;
                if (statement.value?.kind === "call" && statement.value.callee.kind === "identifier" && statement.value.args.every((argument) => !argument.name && !argument.byReference)) {
                    const fn = lookup(environment, statement.value.callee.name);
                    if (isFunction(fn) && statement.value.args.length < fn.params.length) {
                        const bound = statement.value.args.map((argument) => evaluateExpression(argument.value, environment, context));
                        value = partialValue(fn, bound);
                    }
                    else
                        value = evaluateExpression(statement.value, environment, context);
                }
                else
                    value = statement.value ? evaluateExpression(statement.value, environment, context) : null;
                const cls = environment.hasOwn("__class__") ? environment.get("__class__") : undefined;
                const instance = isObject(environment.get("this")) ? environment.get("this") : undefined;
                if (isClass(cls) && isObject(instance))
                    propertySet(instance.properties, statement.name, value);
                else
                    environment.declare(statement.name, value);
                return value;
            }
            case "expression": {
                const value = evaluateExpression(statement.expression, environment, context);
                implicitResult(environment, value, context);
                return value;
            }
            case "output": {
                const value = evaluateExpression(statement.expression, environment, context);
                const suffix = statement.punctuation === "." ? "\r\n" : statement.punctuation === "," ? " " : statement.punctuation === ":" ? "\t" : "";
                context.options.host.print(funToString(value) + suffix);
                return value;
            }
            case "jump": {
                const value = statement.value ? evaluateExpression(statement.value, environment, context) : null;
                if (statement.jump === "raise")
                    throw new RaisedError(value, statement.loc);
                if (statement.jump === "return") {
                    const binding = owner(environment, "result") ?? environment;
                    const returned = statement.value ? value : binding.get("result") ?? null;
                    setResultAliases(binding, returned);
                    throw new ReturnSignal(returned);
                }
                if (statement.jump === "exit") {
                    if (statement.value && !builtinTruthy(value))
                        return null;
                    throw new ExitSignal();
                }
                if (statement.jump === "next") {
                    if (statement.value && !builtinTruthy(value))
                        return null;
                    throw new NextSignal();
                }
                return fail("unsupported jump", statement.loc);
            }
            case "use": {
                const path = resolve(dirname(context.filename), statement.path);
                if (!context.loaded.has(path)) {
                    context.loaded.add(path);
                    const module = context.options.loadModule(path, context.filename);
                    const previous = context.filename;
                    context.filename = module.filename || path;
                    try {
                        executeStatements(module.body, environment, context);
                    }
                    finally {
                        context.filename = previous;
                    }
                }
                if (statement.alias) {
                    const alias = { kind: "object", properties: new Map(environment.entries()) };
                    environment.declare(statement.alias, alias);
                    return alias;
                }
                return null;
            }
            case "if": return executeIf(statement, environment, context);
            case "case": return executeCase(statement, environment, context);
            case "while": return executeWhile(statement, environment, context);
            case "for": return executeFor(statement, environment, context);
            case "loop": return executeLoop(statement, environment, context);
            case "try": return executeTry(statement, environment, context);
            case "function": {
                const cls = environment.hasOwn("__class__") ? environment.get("__class__") : undefined;
                const instance = isObject(environment.get("this")) ? environment.get("this") : undefined;
                const fn = makeFunction(statement.params, statement.body, environment, statement.name, context, statement.loc);
                if (isClass(cls) && isObject(instance))
                    storeClassMethod(instance, cls, statement.name, fn);
                else
                    environment.declare(statement.name, fn);
                return fn;
            }
            case "class": return makeClass(statement, environment, context);
            default: return fail(`unsupported statement: ${statement.kind}`, statement.loc);
        }
    }
    catch (error) {
        preserveError(error, statement.loc);
        throw runtimeError(errorMessage(error), statement.loc, error);
    }
}
function executeIf(statement, environment, context) {
    for (const branch of statement.branches) {
        if (builtinTruthy(evaluateExpression(branch.condition, environment, context))) {
            return executeStatements(branch.body, new Environment(environment), context);
        }
    }
    return statement.elseBody ? executeStatements(statement.elseBody, new Environment(environment), context) : null;
}
function caseMatches(value, condition) {
    if (isRegex(condition)) {
        try {
            const re = new RegExp(condition.source, condition.flags);
            re.lastIndex = 0;
            return re.test(funToString(value));
        }
        catch {
            return false;
        }
    }
    if (isList(condition))
        return listValues(condition).some((item) => caseMatches(value, item));
    return funEquals(value, condition);
}
function executeCase(statement, environment, context) {
    const value = evaluateExpression(statement.value, environment, context);
    const scope = new Environment(environment);
    scope.declare("@", value);
    for (const branch of statement.branches) {
        if (caseMatches(value, evaluateExpression(branch.condition, scope, context))) {
            return executeStatements(branch.body, scope, context);
        }
    }
    if (statement.elseBody)
        return executeStatements(statement.elseBody, scope, context);
    return value;
}
function executeWhile(statement, environment, context) {
    const scope = new Environment(environment);
    let value = null;
    while (builtinTruthy(evaluateExpression(statement.condition, scope, context))) {
        try {
            value = executeStatements(statement.body, scope, context);
        }
        catch (error) {
            if (error instanceof NextSignal)
                continue;
            if (error instanceof ExitSignal)
                break;
            throw error;
        }
    }
    return value;
}
function executeLoop(statement, environment, context) {
    const scope = new Environment(environment);
    let value = null;
    while (true) {
        try {
            value = executeStatements(statement.body, scope, context);
        }
        catch (error) {
            if (error instanceof NextSignal)
                continue;
            if (error instanceof ExitSignal)
                break;
            throw error;
        }
    }
    return value;
}
function iterableEntries(value, loc) {
    if (isList(value)) {
        return [
            ...[...value.named.entries()].map(([key, item], index) => [key, item, index]),
            ...value.items.map((item, index) => [index, item, index]),
        ];
    }
    if (typeof value === "string")
        return [...value].map((item, index) => [index, item, index]);
    if (isObject(value))
        return [...value.properties].map(([key, item]) => [key, item, -1]);
    fail("for-in expects a collection", loc);
}
function executeFor(statement, environment, context) {
    const scope = new Environment(environment);
    for (const name of statement.variables)
        scope.declare(name, null);
    let value = null;
    if (statement.mode === "numeric") {
        const from = funToNumber(evaluateExpression(statement.from, environment, context));
        const to = funToNumber(evaluateExpression(statement.to, environment, context));
        const step = statement.step ? funToNumber(evaluateExpression(statement.step, environment, context)) : 1;
        if (step === 0)
            fail("for step cannot be zero", statement.loc);
        for (let current = from; step > 0 ? current <= to : current >= to; current += step) {
            scope.declare(statement.variables[0], current);
            try {
                value = executeStatements(statement.body, scope, context);
            }
            catch (error) {
                if (error instanceof NextSignal)
                    continue;
                if (error instanceof ExitSignal)
                    break;
                throw error;
            }
        }
        return value;
    }
    const iterable = evaluateExpression(statement.iterable, environment, context);
    for (const [key, item, index] of iterableEntries(iterable, statement.loc)) {
        if (statement.variables.length === 1)
            scope.declare(statement.variables[0], item);
        else if (statement.variables.length === 2) {
            scope.declare(statement.variables[0], typeof key === "string" ? key : item);
            scope.declare(statement.variables[1], typeof key === "string" ? item : index);
        }
        else {
            scope.declare(statement.variables[0], typeof key === "string" ? key : null);
            scope.declare(statement.variables[1], item);
            scope.declare(statement.variables[2], index < 0 ? null : index);
        }
        try {
            value = executeStatements(statement.body, scope, context);
        }
        catch (error) {
            if (error instanceof NextSignal)
                continue;
            if (error instanceof ExitSignal)
                break;
            throw error;
        }
    }
    return value;
}
function executeTry(statement, environment, context) {
    let value = null;
    let pending;
    try {
        value = executeStatements(statement.body, new Environment(environment), context);
    }
    catch (error) {
        if (isControl(error))
            pending = error;
        else if (statement.exceptBody) {
            const scope = new Environment(environment);
            scope.declare("@", error instanceof RaisedError ? error.value : errorMessage(error));
            scope.declare("@@", nativeErrorLocation(error, statement.loc));
            try {
                value = executeStatements(statement.exceptBody, scope, context);
            }
            catch (exceptError) {
                pending = exceptError;
            }
        }
        else
            pending = error;
    }
    if (statement.finallyBody) {
        try {
            executeStatements(statement.finallyBody, new Environment(environment), context);
        }
        catch (finallyError) {
            pending = finallyError;
        }
    }
    if (pending !== undefined)
        throw pending;
    return value;
}
function nativeErrorLocation(error, fallback) {
    const loc = error instanceof FunError ? error.loc ?? fallback : error instanceof RaisedError ? error.loc : fallback;
    const message = error instanceof RaisedError ? funToString(error.value) : errorMessage(error);
    return {
        kind: "native",
        name: `${message} at ${loc.line}:${loc.column}`,
        invoke: () => `${loc.line}:${loc.column}`,
    };
}
function numeric(value, loc) {
    try {
        return funToNumber(value);
    }
    catch (error) {
        throw runtimeError(errorMessage(error), loc, error);
    }
}
function integerOperand(value, loc) {
    return funToInteger(numeric(value, loc)) | 0;
}
function compare(left, right) {
    if (isTime(left) && isTime(right))
        return left.value.getTime() - right.value.getTime();
    if ((typeof left === "number" || typeof left === "bigint") && (typeof right === "number" || typeof right === "bigint"))
        return Number(left) - Number(right);
    if (typeof left === "number" && typeof right === "string" && right.trim() !== "" && Number.isFinite(Number(right)))
        return left - Number(right);
    if (typeof right === "number" && typeof left === "string" && left.trim() !== "" && Number.isFinite(Number(left)))
        return Number(left) - right;
    const a = funToString(left);
    const b = funToString(right);
    return a < b ? -1 : a > b ? 1 : 0;
}
function regexTest(pattern, value, loc) {
    try {
        const re = new RegExp(pattern.source, pattern.flags);
        re.lastIndex = 0;
        return re.test(funToString(value));
    }
    catch (error) {
        throw runtimeError(errorMessage(error), loc, error);
    }
}
function applyOverride(left, operator, right, loc) {
    const method = memberValue(left, operator, loc);
    if (!isFunction(method) && !isNative(method))
        fail(`operator ${operator} is not implemented for ${funToString(left)}`, loc);
    return callValue(method, [right], new Map(), loc, isObject(left) ? left : undefined);
}
function binaryValues(operator, left, right, loc) {
    if (operator === "and")
        return builtinTruthy(left) ? right : left;
    if (operator === "or")
        return builtinTruthy(left) ? left : right;
    if (operator === "xor")
        return builtinTruthy(left) !== builtinTruthy(right);
    if (operator === "=" || operator === "==")
        return funEquals(left, right);
    if (operator === "<>" || operator === "!=")
        return !funEquals(left, right);
    if (operator === "<")
        return compare(left, right) < 0;
    if (operator === "<=")
        return compare(left, right) <= 0;
    if (operator === ">")
        return compare(left, right) > 0;
    if (operator === ">=")
        return compare(left, right) >= 0;
    if (operator === "in") {
        if (isRegex(right))
            return regexTest(right, left, loc);
        if (isList(right))
            return listValues(right).some((value) => funEquals(value, left)) || (typeof left === "string" && right.named.has(left));
        if (isObject(right))
            return typeof left === "string" && right.properties.has(left);
        if (typeof right === "string")
            return right.includes(funToString(left));
        return false;
    }
    if (operator === "not in")
        return !binaryValues("in", left, right, loc);
    if (operator === "=~" || operator === "matches")
        return regexTest(isRegex(right) ? right : { kind: "regex", source: funToString(right), flags: "" }, left, loc);
    if (operator === "!~")
        return !binaryValues("=~", left, right, loc);
    if (operator === "&")
        return funToString(left) + funToString(right);
    if (operator.startsWith("."))
        return applyOverride(left, operator.slice(1), right, loc);
    if (isObject(left)) {
        const method = memberValue(left, operator, loc);
        if (isFunction(method) || isNative(method))
            return callValue(method, [right], new Map(), loc, left);
    }
    if (operator === "+" && isTime(left) && (typeof right === "number" || typeof right === "bigint"))
        return { kind: "time", value: new Date(left.value.getTime() + Number(right) * 86_400_000) };
    if (operator === "-" && isTime(left) && (typeof right === "number" || typeof right === "bigint"))
        return { kind: "time", value: new Date(left.value.getTime() - Number(right) * 86_400_000) };
    if (operator === "-" && isTime(left) && isTime(right))
        return (left.value.getTime() - right.value.getTime()) / 86_400_000;
    const a = numeric(left, loc);
    const b = numeric(right, loc);
    switch (operator) {
        case "+": return typeof left === "string" || typeof right === "string" ? funToString(left) + funToString(right) : a + b;
        case "-": return a - b;
        case "*": return a * b;
        case "/":
            if (b === 0)
                fail("Floating point division by zero", loc);
            return a / b;
        case "\\":
        case "div":
            if (b === 0)
                fail("Floating point division by zero", loc);
            return Math.trunc(a / b);
        case "%":
        case "mod":
            if (b === 0)
                fail("Floating point division by zero", loc);
            return a % b;
        case "^": return a ** b;
        case "<<": return integerOperand(left, loc) << (funToInteger(b) & 31);
        case ">>": return integerOperand(left, loc) >> (funToInteger(b) & 31);
        case ">>>": return integerOperand(left, loc) >>> (funToInteger(b) & 31);
        case "bit and":
        case "?": return integerOperand(left, loc) & integerOperand(right, loc);
        case "bit or": return integerOperand(left, loc) | integerOperand(right, loc);
        case "bit xor":
        case "~":
        case "#": return integerOperand(left, loc) ^ integerOperand(right, loc);
        default: fail(`unsupported operator: ${operator}`, loc);
    }
}
function unaryValue(operator, value, loc) {
    if (operator === "not")
        return !builtinTruthy(value);
    if (operator === "bit not" || operator === "~")
        return (~integerOperand(value, loc)) >>> 0;
    if (operator === "+")
        return numeric(value, loc);
    if (operator === "-")
        return -numeric(value, loc);
    fail(`unsupported unary operator: ${operator}`, loc);
}
function evaluateCallee(expression, environment, context) {
    if (expression.kind === "member") {
        const receiver = evaluateExpression(expression.object, environment, context);
        if ((receiver === null || receiver === undefined) && expression.optional)
            return { value: null };
        return { value: memberValue(receiver, expression.property, expression.loc), receiver: isObject(receiver) ? receiver : undefined, property: expression.property };
    }
    if (expression.kind === "index") {
        const receiver = evaluateExpression(expression.object, environment, context);
        if ((receiver === null || receiver === undefined) && expression.optional)
            return { value: null };
        const index = evaluateExpression(expression.index, environment, context);
        return { value: indexValue(receiver, index, expression.loc, expression.forced), receiver: isObject(receiver) ? receiver : undefined, index: true };
    }
    return { value: evaluateExpression(expression, environment, context) };
}
function evaluateCall(node, environment, context) {
    if (node.callee.kind === "identifier" && node.callee.name === "print") {
        const values = node.args.map((argument) => evaluateExpression(argument.value, environment, context));
        context.options.host.print(values.map(funToString).join(" "));
        return null;
    }
    const callee = evaluateCallee(node.callee, environment, context);
    const args = [];
    const references = [];
    const named = new Map();
    for (const argument of node.args) {
        const value = evaluateExpression(argument.value, environment, context);
        if (argument.name) {
            if (named.has(argument.name))
                fail(`duplicate argument: ${argument.name}`, argument.loc);
            named.set(argument.name, value);
        }
        else {
            args.push(value);
            references.push(argument.byReference ? referenceTarget(argument.value, environment, context) : undefined);
        }
    }
    if (node.callee.kind === "function" && node.callee.name && node.callee.body.length === 0) {
        const original = lookup(environment, node.callee.name);
        if (!isFunction(original))
            fail(`undefined function: ${node.callee.name}`, node.loc);
        return {
            kind: "function", name: original.name, params: original.params.slice(args.length), closure: original.closure,
            invoke(rest, restNamed, loc) { return original.invoke([...args, ...rest], new Map([...named, ...restNamed]), loc); },
        };
    }
    if (node.callee.partial && isFunction(callee.value)) {
        const fn = callee.value;
        const bound = isList(args[0]) ? listValues(args[0]) : args;
        return {
            kind: "function", name: fn.name, params: fn.params.slice(bound.length), closure: fn.closure,
            invoke(rest, restNamed, loc) { return fn.invoke([...bound, ...rest], new Map([...named, ...restNamed]), loc); },
        };
    }
    if (isNative(callee.value) && callee.value.name === "eval") {
        const receiver = node.callee.kind === "member" ? evaluateExpression(node.callee.object, environment, context) : args[0];
        return evaluateString(funToString(receiver), environment, context, node.loc);
    }
    if (!isFunction(callee.value) && !isNative(callee.value) && !isClass(callee.value) && callee.property && ["length", "count", "@count"].includes(callee.property))
        return callee.value;
    return callValue(callee.value, args, named, node.loc, callee.receiver, references);
}
function evaluateString(source, environment, context, loc) {
    const interpolated = source.replace(/\$\$\(\)|\$\$|\$@|\$[A-Za-z_]\w*/g, (token) => {
        if (token === "$@@()") {
            const value = lookup(environment, "@@");
            return isNative(value) ? funToString(value.invoke([], new Map(), loc)) : funToString(value);
        }
        const name = token === "$@" ? "@" : token === "$@@" ? "@@" : token.slice(1);
        return funToString(lookup(environment, name));
    });
    if (interpolated !== source)
        return interpolated;
    try {
        const program = parse(tokenize(source, context.filename), context.filename);
        return evaluateProgram(program, environment, context, loc).value;
    }
    catch (error) {
        preserveError(error, loc);
        throw runtimeError(errorMessage(error), loc, error);
    }
}
function evaluatePipelineStage(expression, piped, environment, context) {
    if (expression.kind === "binary") {
        const left = evaluatePipelineStage(expression.left, piped, environment, context);
        return binaryValues(expression.operator, left, evaluateExpression(expression.right, environment, context), expression.loc);
    }
    if (expression.kind === "call") {
        const call = expression;
        const withValue = { ...call, args: [{ value: { kind: "var-reference", name: "@", loc: call.loc }, loc: call.loc }, ...call.args] };
        const scope = new Environment(environment);
        scope.declare("@", piped);
        scope.declare("result", piped);
        return evaluateCall(withValue, scope, context);
    }
    const callee = evaluateCallee(expression, environment, context);
    return callValue(callee.value, [piped], new Map(), expression.loc, callee.receiver);
}
function evaluateExpression(node, environment, context) {
    try {
        switch (node.kind) {
            case "literal": return node.value;
            case "identifier": {
                if (node.optional && !environment.has(node.name)) {
                    const instance = instanceObject(environment);
                    if (!instance?.properties.has(node.name))
                        return null;
                }
                const value = lookup(environment, node.name);
                if (value === undefined && !node.optional)
                    fail(`undefined variable: ${node.name}`, node.loc);
                return value;
            }
            case "var-reference": {
                const value = lookup(environment, node.name);
                if (value === undefined)
                    fail(`undefined variable: ${node.name}`, node.loc);
                return value;
            }
            case "time": {
                const raw = node.text.replace(/^['"`]|['"`]$/g, "");
                const date = new Date(raw.includes("T") ? raw : raw.replace(" ", "T"));
                if (Number.isNaN(date.getTime()))
                    fail(`invalid time: ${node.text}`, node.loc);
                return { kind: "time", value: date };
            }
            case "regex": {
                try {
                    new RegExp(node.source, node.flags);
                }
                catch (error) {
                    throw runtimeError(errorMessage(error), node.loc, error);
                }
                return { kind: "regex", source: node.source, flags: node.flags };
            }
            case "array": {
                const items = [];
                const named = new Map();
                for (const item of node.items) {
                    const value = evaluateExpression(item.value, environment, context);
                    if (item.key !== undefined)
                        named.set(item.key, value);
                    else
                        items.push(value);
                }
                return makeList(items, named);
            }
            case "unary": {
                const value = evaluateExpression(node.argument, environment, context);
                if (node.operator === "new") {
                    if (isList(value))
                        return { ...makeList([...value.items], new Map(value.named)), isMap: value.named.size > 0 || value.items.length === 0 };
                    return value;
                }
                return unaryValue(node.operator, value, node.loc);
            }
            case "binary": {
                const left = evaluateExpression(node.left, environment, context);
                if (node.operator === "and")
                    return builtinTruthy(left) ? evaluateExpression(node.right, environment, context) : left;
                if (node.operator === "or")
                    return builtinTruthy(left) ? left : evaluateExpression(node.right, environment, context);
                if (node.operator === "|")
                    return evaluatePipelineStage(node.right, left, environment, context);
                return binaryValues(node.operator, left, evaluateExpression(node.right, environment, context), node.loc);
            }
            case "assignment": {
                const value = evaluateExpression(node.value, environment, context);
                const assigned = node.operator === "=" ? value : binaryValues(node.operator.slice(0, -1), readTarget(node.target, environment, context), value, node.loc);
                writeTarget(node.target, assigned, environment, context);
                return assigned;
            }
            case "call": return evaluateCall(node, environment, context);
            case "member": {
                const receiver = evaluateExpression(node.object, environment, context);
                if ((receiver === null || receiver === undefined) && node.optional)
                    return null;
                return memberValue(receiver, node.property, node.loc);
            }
            case "index": {
                const receiver = evaluateExpression(node.object, environment, context);
                if ((receiver === null || receiver === undefined) && node.optional)
                    return null;
                return indexValue(receiver, evaluateExpression(node.index, environment, context), node.loc, node.forced);
            }
            case "function": {
                const fn = makeFunction(node.params, node.body, environment, node.name, context, node.loc);
                if (node.name) {
                    // Named function expressions may also be Fun's `fun name(bound...)` partial syntax.
                    const existing = lookup(environment, node.name);
                    if (isFunction(existing) && !node.body.length) {
                        const extra = node;
                        const bound = extra.bound ?? (extra.args ?? []).map((argument) => evaluateExpression(argument, environment, context));
                        if (bound.length)
                            return partialValue(existing, bound);
                    }
                }
                return fn;
            }
            default: return fail("unsupported expression", node.loc);
        }
    }
    catch (error) {
        preserveError(error, node.loc);
        throw runtimeError(errorMessage(error), node.loc, error);
    }
}
function partialValue(fn, bound) {
    return {
        kind: "function", name: fn.name, params: fn.params.slice(bound.length), closure: fn.closure,
        invoke(args, named, loc) { return fn.invoke([...bound, ...args], named, loc); },
    };
}
function evaluateProgram(program, environment, context, loc) {
    const previous = context.filename;
    context.filename = program.filename || previous;
    try {
        return { value: executeStatements(program.body, environment, context), environment };
    }
    catch (error) {
        preserveError(error, loc ?? program.body[0]?.loc ?? { line: 1, column: 1, offset: 0 });
        throw runtimeError(errorMessage(error), loc ?? program.body[0]?.loc ?? { line: 1, column: 1, offset: 0 }, error);
    }
    finally {
        context.filename = previous;
    }
}
export function evaluate(program, environment, options, loc) {
    const context = { options, filename: program.filename, frames: [], loaded: new Set() };
    activeContexts.push(context);
    try {
        return evaluateProgram(program, environment, context, loc);
    }
    catch (error) {
        if (error instanceof ReturnSignal)
            return { value: error.value, environment };
        if (error instanceof ExitSignal)
            return { value: environment.get("result"), environment };
        if (error instanceof RaisedError)
            throw runtimeError(funToString(error.value), error.loc, error);
        if (error instanceof NextSignal)
            throw runtimeError("next used outside a loop", loc ?? program.body[0]?.loc ?? { line: 1, column: 1, offset: 0 });
        throw error;
    }
    finally {
        activeContexts.pop();
    }
}
