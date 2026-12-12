import assert from "node:assert/strict";
import test from "node:test";
import { evaluate } from "../dist/evaluator.js";
import { installBuiltins } from "../dist/builtins.js";
import { Environment } from "../dist/environment.js";
import { FunError } from "../dist/types.js";
import { runSource } from "../dist/runner.js";
import { funToString, isList, isObject } from "../dist/values.js";

const loc = { line: 1, column: 1, offset: 0 };
const at = (line = 1) => ({ line, column: 1, offset: line - 1 });
const program = (...body) => ({ kind: "program", body, filename: "runtime.test.fun" });
const lit = (value, line) => ({ kind: "literal", value, loc: at(line) });
const id = (name, line) => ({ kind: "identifier", name, loc: at(line) });
const ref = (name, line) => ({ kind: "var-reference", name, loc: at(line) });
const array = (...items) => ({ kind: "array", items: items.map((item) => ({ key: item?.key, value: item.value })), loc });
const item = (value, key) => ({ value, key });
const variable = (name, value, line) => ({ kind: "variable", name, value, loc: at(line) });
const expression = (value, line) => ({ kind: "expression", expression: value, loc: at(line) });
const output = (value, punctuation = ".", line) => ({ kind: "output", expression: value, punctuation, loc: at(line) });
const jump = (kind, value, line) => ({ kind: "jump", jump: kind, value, loc: at(line) });
const binary = (operator, left, right, line) => ({ kind: "binary", operator, left, right, loc: at(line) });
const unary = (operator, argument, line) => ({ kind: "unary", operator, argument, loc: at(line) });
const member = (object, property, optional, line) => ({ kind: "member", object, property, optional, loc: at(line) });
const index = (object, key, optional, line) => ({ kind: "index", object, index: key, optional, loc: at(line) });
const assign = (target, operator, value, line) => ({ kind: "assignment", target, operator, value, loc: at(line) });
const set = (target, operator, value, line) => expression(assign(target, operator, value, line));
const argument = (value, name, byReference = false, line) => ({ value, name, byReference, loc: at(line) });
const call = (callee, args = [], line) => ({ kind: "call", callee, args, loc: at(line) });
const lambda = (params, body, name, line) => ({ kind: "function", name, params, body, loc: at(line) });
const fun = (name, params, body, line) => ({ kind: "function", name, params, body, loc: at(line) });
const klass = (name, params, body, base, line) => ({ kind: "class", name, params, body, base, loc: at(line) });
const iff = (branches, elseBody, line) => ({ kind: "if", branches: branches.map(([condition, body]) => ({ condition, body })), elseBody, loc: at(line) });
const loop = (body, line) => ({ kind: "loop", body, loc: at(line) });
const whiles = (condition, body, line) => ({ kind: "while", condition, body, loc: at(line) });
const fors = (variables, from, to, step, body, line) => ({ kind: "for", mode: "numeric", variables, from, to, step, body, loc: at(line) });
const forIn = (variables, iterable, body, line) => ({ kind: "for", mode: "in", variables, iterable, body, loc: at(line) });
const tries = (body, exceptBody, finallyBody, line) => ({ kind: "try", body, exceptBody, finallyBody, loc: at(line) });

function run(body, host = {}) {
  const stdout = [];
  const stderr = [];
  const files = new Map();
  const runtimeHost = {
    print: (text) => stdout.push(text),
    error: (text) => stderr.push(text),
    readFile: (path) => files.has(path) ? files.get(path) : host.readFile?.(path) ?? "",
    writeFile: (path, text) => files.set(path, text),
    ...host,
  };
  const environment = new Environment();
  installBuiltins(environment, runtimeHost);
  const result = evaluate(program(...body), environment, { host: runtimeHost, loadModule: host.loadModule ?? (() => { throw new Error("module not found"); }) });
  return { ...result, stdout, stderr, files, environment };
}

function valueOf(body) {
  return run(body).value;
}

test("dynamic values, output punctuation, print and implicit result", () => {
  const result = run([
    variable("x", lit(1)),
    set(id("x"), "=", lit("changed")),
    output(id("x"), "", 2),
    output(lit(2), ",", 3),
    output(lit(3), ":", 4),
    output(lit(4), ".", 5),
    expression(call(id("print"), [argument(lit("host"))])),
    expression(id("x")),
  ]);
  assert.deepEqual(result.stdout, ["changed", "2 ", "3\t", "4\r\n", "host"]);
  assert.equal(result.value, "changed");
  assert.equal(result.environment.get("x"), "changed");
});

test("block scopes shadow while ordinary assignment finds the nearest binding", () => {
  const result = run([
    variable("a", lit(1)), variable("b", lit(2)),
    iff([[
      lit(true),
      [variable("a", lit(3)), set(id("b"), "=", lit(20)),
        iff([[lit(true), [variable("a", lit(4)), set(id("b"), "=", lit(30))]]])],
    ]]),
    expression(binary("&", binary("&", id("a"), lit(":")), id("b"))),
  ]);
  assert.equal(result.value, "1:30");
  assert.equal(result.environment.get("a"), 1);
  assert.equal(result.environment.get("b"), 30);
});

test("closures keep captured cells and named functions recurse", () => {
  const counter = fun("counter", [], [
    variable("i", lit(0)),
    jump("return", lambda([], [set(id("i"), "+=", lit(1)), set(id("result"), "=", id("i"))])),
  ]);
  const recursiveCall = call(id("fact"), [argument(binary("-", id("n"), lit(1)))]);
  const factorial = fun("fact", ["n"], [
    iff([
      [binary(">", id("n"), lit(1)), [jump("return", binary("*", id("n"), recursiveCall))]],
      [lit(true), [jump("return", lit(1))]],
    ]),
  ]);
  const result = run([
    counter, factorial, variable("c", call(id("counter"))),
    expression(call(id("c"))), expression(call(id("c"))), expression(call(id("fact"), [argument(lit(6))])),
  ]);
  assert.equal(result.value, 720);
  assert.equal(result.environment.get("result"), 720);
});

test("named arguments default to nil and var arguments write through", () => {
  const swap = fun("swap", ["a", "b"], [variable("t", id("a")), set(id("a"), "=", id("b")), set(id("b"), "=", id("t"))]);
  const defaults = fun("defaults", ["a", "b", "c"], [expression(binary("&", binary("&", binary("&", funToStringValue(id("a")), lit(":")), funToStringValue(id("b"))), binary("&", lit(":"), funToStringValue(id("c")))))]);
  function funToStringValue(value) { return call(id("toStr"), [argument(value)]); }
  const result = run([
    swap, defaults, variable("x", lit(1)), variable("y", lit(9)),
    expression(call(id("swap"), [argument(id("x")), argument(id("y"))])),
    expression(call(id("swap"), [argument(ref("x"), undefined, true), argument(ref("y"), undefined, true)])),
    expression(binary("&", id("x"), id("y"))),
    expression(call(id("defaults"), [argument(lit(7), "c")])),
  ]);
  assert.equal(result.environment.get("x"), 9);
  assert.equal(result.environment.get("y"), 1);
  assert.equal(result.value, "::7");
});

test("lambdas, partial application, pipelines and compose work", () => {
  const add = fun("add", ["a", "b"], [jump("return", binary("+", id("a"), id("b")))]);
  const twice = lambda(["x"], [jump("return", binary("*", id("x"), lit(2)))]);
  const plusOne = lambda(["x"], [jump("return", binary("+", id("x"), lit(1)))]);
  const partial = call(id("partial"), [argument(id("add")), argument(array(item(lit(10))))]);
  const pipeline = { ...binary("|", lit(3), call(id("twice"))), loc: at(9) };
  const result = run([
    add, variable("twice", twice), variable("plusOne", plusOne), variable("p", partial),
    expression(call(id("p"), [argument(lit(5))])),
    expression(pipeline),
    expression(call(id("compose"), [argument(array(item(id("twice")), item(id("plusOne")))), argument(lit(3))])),
  ]);
  assert.equal(result.value, 8);
  assert.equal(result.environment.get("result"), 8);
});

test("classes construct fields, methods, this, inheritance and base dispatch", () => {
  const baseClass = klass("Base", ["name"], [
    variable("name", id("name")),
    fun("getName", [], [jump("return", member(id("this"), "name"))]),
  ]);
  const childClass = klass("Child", ["name"], [
    fun("getName", [], [jump("return", binary("&", call(member(id("base"), "getName"), []), lit("!")))]),
    fun("setName", ["value"], [set(member(id("this"), "name"), "=", id("value"))]),
  ], id("Base"));
  const result = run([
    baseClass, childClass, variable("obj", call(id("Child"), [argument(lit("Ada"))])),
    expression(call(member(id("obj"), "getName"))),
    expression(call(member(id("obj"), "setName"), [argument(lit("Lin"))])),
    expression(call(member(id("obj"), "getName"))),
  ]);
  assert.equal(result.value, "Lin!");
  assert.equal(result.environment.get("obj").properties.get("name"), "Lin");
});

test("operator overloads and indexed member assignment are dispatched", () => {
  const numberClass = klass("Number", ["n"], [
    set(index(id("this"), lit("+")), "=", lambda(["other"], [jump("return", binary("+", id("n"), id("other")))])),
    variable("values", array(item(lit(1), "a"), item(lit(2)))),
  ]);
  const result = run([
    numberClass, variable("n", call(id("Number"), [argument(lit(10))])),
    expression(binary(".+", id("n"), lit(4))),
    set(index(member(id("n"), "values"), lit(-1)), "=", lit(8)),
    expression(index(member(id("n"), "values"), lit("a"))),
    expression(index(member(id("n"), "values"), lit(-1))),
  ]);
  assert.equal(result.value, 8);
  assert.equal(result.environment.get("result"), 8);
});

test("lists and named mappings support negative indexes, membership and collection builtins", () => {
  const values = array(item(lit(1)), item(lit(2)), item(lit(3)));
  const mapping = array(item(lit("x"), "a"), item(lit("y"), "b"));
  const result = run([
    variable("values", values), variable("mapping", mapping),
    set(index(id("values"), lit(-1)), "=", lit(9)),
    expression(index(id("values"), lit(-1))),
    expression(lit(2).kind === "literal" ? binary("in", lit(2), id("values")) : lit(false)),
    expression(member(id("mapping"), "a")),
    expression(member(id("values"), "@count")),
    expression(call(member(id("values"), "@add"), [argument(lit(4))])),
    expression(call(member(id("values"), "@toJson"))),
  ]);
  assert.equal(result.value, "[1,2,9,4]");
  assert.equal(result.environment.get("result"), "[1,2,9,4]");
});

test("map, filter, find and list each invoke user lambdas", () => {
  const double = lambda(["v"], [jump("return", binary("*", id("v"), lit(2)))]);
  const odd = lambda(["v"], [jump("return", binary("!=", binary("mod", id("v"), lit(2)), lit(0)))]);
  const values = array(item(lit(1)), item(lit(2)), item(lit(3)));
  const result = run([
    variable("double", double), variable("odd", odd), variable("values", values),
    expression(call(id("map"), [argument(id("double")), argument(id("values"))])),
    expression(call(id("filter"), [argument(id("values")), argument(id("odd"))])),
    expression(call(id("find"), [argument(id("values")), argument(id("odd"))])),
  ]);
  assert.equal(result.value, 1);
  assert.equal(funToString(result.environment.get("result")), "1");
  const mapped = run([variable("double", double), variable("values", values), expression(call(id("map"), [argument(id("double")), argument(id("values"))]))]);
  assert.equal(funToString(mapped.value), "[2,4,6]");
});

test("if, case, while, numeric for, for-in, next and exit control flow", () => {
  const result = run([
    variable("sum", lit(0)),
    iff([[lit(false), [jump("raise", lit("bad"))]], [lit(true), [set(id("sum"), "+=", lit(1))]]], [set(id("sum"), "+=", lit(100))]),
    fors(["i"], lit(1), lit(5), lit(1), [jump("next", undefined, 8), set(id("sum"), "+=", id("i"))]),
    fors(["i"], lit(1), lit(3), lit(1), [jump("exit", undefined, 9), set(id("sum"), "+=", lit(100))]),
    whiles(binary("<", id("sum"), lit(20)), [set(id("sum"), "+=", lit(1))]),
    forIn(["k", "v"], array(item(lit(4), "a"), item(lit(5), "b")), [set(id("sum"), "+=", binary("+", id("v"), lit(0)))]),
    expression(id("sum")),
  ]);
  assert.equal(result.value, 29);
});

test("loop supports conditional next and exit", () => {
  const result = run([
    variable("i", lit(0)), variable("sum", lit(0)),
    loop([
      set(id("i"), "+=", lit(1)),
      jump("exit", undefined, 4),
      set(id("sum"), "+=", id("i")),
    ]),
    expression(id("sum")),
  ]);
  assert.equal(result.value, 0);
  const conditional = run([
    variable("i", lit(0)), variable("sum", lit(0)),
    loop([
      set(id("i"), "+=", lit(1)),
      { ...jump("exit", undefined), value: binary(">", id("i"), lit(4)) },
      { ...jump("next", undefined), value: binary("=", binary("mod", id("i"), lit(2)), lit(0)) },
      set(id("sum"), "+=", id("i")),
    ]),
    expression(id("sum")),
  ]);
  assert.equal(conditional.value, 4);
});

test("raise and runtime errors enter except while finally always runs", () => {
  const finallyFlag = variable("flag", lit(0));
  const result = run([
    finallyFlag,
    tries([
      jump("raise", lit("boom")),
      jump("raise", lit("unreachable")),
    ], [set(id("flag"), "=", lit(1))], [set(id("flag"), "+=", lit(2))]),
    tries([expression(binary("/", lit(1), lit(0)))], [set(id("flag"), "+=", lit(4))]),
    expression(id("flag")),
  ]);
  assert.equal(result.value, 7);
  const returning = run([
    fun("f", [], [tries([jump("return", lit(42))], undefined, [set(id("flag"), "=", lit(1))])]),
    variable("flag", lit(0)), expression(call(id("f"))), expression(id("flag")),
  ]);
  assert.equal(returning.environment.get("flag"), 1);
});

test("arithmetic, 32-bit operations, comparisons, concat, short circuit and regex", () => {
  const result = run([
    variable("calls", lit(0)),
    expression(binary("^", lit(2), lit(5))),
    expression(binary("div", lit(-7), lit(2))),
    expression(binary("bit xor", lit(5), lit(3))),
    expression(binary("<<", lit(1), lit(4))),
    expression(binary("<=", lit(3), lit(3))),
    expression(binary("&", lit("a"), lit(2))),
    expression(binary("and", lit(false), assign(id("calls"), "+=", lit(1)))),
    expression(id("calls")),
    expression(binary("=~", lit("abc123"), { kind: "regex", source: "\\d+", flags: "", loc })),
    expression(call(member(lit("a1b2"), "replace"), [argument({ kind: "regex", source: "\\d", flags: "g", loc }), argument(lit("[$0]"))])),
  ]);
  assert.equal(result.value, "a[1]b[2]");
  assert.equal(result.environment.get("result"), "a[1]b[2]");
  assert.equal(result.environment.get("calls"), 0);
});

test("optional access, time values and string/number methods", () => {
  const result = run([
    variable("nil", lit(null)),
    expression(member(id("nil"), "x", true)),
    expression(index(id("nil"), lit(0), true)),
    expression({ kind: "time", text: "'2020-01-02 03:04:05'", loc }),
    expression(call(member(lit("Abc"), "lower"))),
    expression(call(member(lit("Abc"), "length"))),
    expression(call(member(lit(4), "sqrt"))),
    expression(call(member(lit("x$y"), "eval"))),
    variable("y", lit(7)),
    expression(call(member(lit("x$y"), "eval"))),
  ]);
  assert.equal(result.value, "x7");
});

test("save/load, type/of, assert and math builtins use the host contract", () => {
  const result = run([
    expression(call(id("save"), [argument(lit("sample.txt")), argument(lit("hello"))])),
    expression(call(id("load"), [argument(lit("sample.txt"))])),
    expression(call(id("type"), [argument(array())])),
    expression(call(id("assert"), [argument(lit(true)), argument(lit("ok"))])),
    expression(call(id("pow"), [argument(lit(2)), argument(lit(3))])),
  ]);
  assert.equal(result.value, 8);
  assert.equal(result.files.get("sample.txt"), "hello");
  assert.equal(result.environment.get("@"), 8);
  assert.throws(() => run([expression(call(id("assert"), [argument(lit(false)), argument(lit("nope"))]))]), (error) => error instanceof FunError && error.message === "nope");
});

test("use loads once and exposes an alias namespace", () => {
  let loads = 0;
  const module = program(variable("answer", lit(42)), fun("get", [], [jump("return", id("answer"))]));
  const result = run([
    { kind: "use", path: "module.fun", loc }, { kind: "use", path: "module.fun", alias: "lib", loc: at(2) },
    expression(call(member(id("lib"), "get"))),
  ], { loadModule: () => { loads++; return module; } });
  assert.equal(result.value, 42);
  assert.equal(loads, 1);
  assert.ok(isObject(result.environment.get("lib")));
});

test("source-level closure, curry, class, collection, case and exception integration", () => {
  const result = runSource(`
fun counter() {
  var i = 0;
  return fun() { i += 1; result = i; };
}
var c = counter();
?. c(); ?. c();
fun mul(a, b) { return a * b; }
var m = fun mul(3);
?. m(4);
class Base(v) {
  var value = v;
  fun get() { return this.value; }
}
class Child = Base(v) {
  fun get() { return base.get() + 1; }
}
?. Child(4).get();
var xs = [1, 2, 3, 4];
?. map(x -> x * 2, xs);
?. filter(xs, x -> x mod 2 = 0);
?. find(xs, x -> x > 2);
case 2 is
  when 1 do ?. 'wrong';
  when 2 do ?. 'case';
  else ?. 'wrong';
end case;
var flag = 0;
try
  raise 'x';
except
  flag = 1;
finally
  flag += 2;
end try;
?. flag;
`, "integration.fun", { print: () => {}, error: () => {} });
  assert.equal(result.stdout, "1\r\n2\r\n12\r\n5\r\n[2,4,6,8]\r\n[2,4]\r\n3\r\ncase\r\n3\r\n");
});

test("runtime failures retain source locations", () => {
  assert.throws(() => run([expression(id("missing", 19))]), (error) => {
    assert.ok(error instanceof FunError);
    assert.equal(error.kind, "runtime");
    assert.deepEqual(error.loc, at(19));
    return true;
  });
  assert.throws(() => run([expression(binary("/", lit(1), lit(0), 23))]), (error) => error instanceof FunError && error.loc.line === 23);
  assert.throws(() => run([jump("raise", lit("raised"), 31)]), (error) => error instanceof FunError && error.message === "raised" && error.loc.line === 31);
});

test("declarations are hoisted for forward calls and construction", () => {
  const result = run([
    variable("obj", call(id("Later"))),
    expression(call(id("answer"))),
    expression(member(id("obj"), "value")),
    klass("Later", [], [variable("value", lit(5))], undefined, 8),
    fun("answer", [], [jump("return", lit(42))], 9),
    expression(member(id("obj"), "value"), 10),
  ]);
  assert.equal(result.value, 5);
  assert.equal(result.environment.get("result"), 5);
});
