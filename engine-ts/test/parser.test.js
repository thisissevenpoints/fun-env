import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { tokenize } from "../dist/lexer.js";
import { parse } from "../dist/parser.js";
import { FunError } from "../dist/types.js";

const filename = "parser.test.fun";
const parseSource = (source, name = filename) => parse(tokenize(source, name), name);
const expression = (source) => {
  const program = parseSource(source);
  assert.equal(program.body.length, 1);
  assert.equal(program.body[0].kind, "expression");
  return program.body[0].expression;
};
const values = (tokens) => tokens.filter((token) => token.type !== "eof").map((token) => token.value);
const parseError = (source) => assert.throws(() => parseSource(source), (error) => {
  assert.ok(error instanceof FunError);
  assert.equal(error.kind, "parse");
  assert.ok(error.loc);
  assert.match(error.message, /parser\.test\.fun:/);
  return true;
});

test("tokenizes line and paired block comments", () => {
  const tokens = tokenize("# hash\r\n// slash\n#* paired\ncomment *#\nvar x = 1;", filename);
  assert.deepEqual(values(tokens), ["var", "x", "=", "1", ";"]);
  assert.equal(tokens[0].loc.line, 5);
  assert.equal(tokens[0].loc.column, 1);
  assert.deepEqual(values(tokenize("#* official terminator #\n42")), ["42"]);
});

test("tokenizes quote styles with doubled-delimiter escapes", () => {
  const tokens = tokenize("['it''s', \"a\"\"b\", `c``d`, '\\n', '', \"\", ``]", filename);
  assert.deepEqual(tokens.filter((token) => token.type === "string").map((token) => token.value), ["it's", 'a"b', "c`d", "\\n", "", "", ""]);
  assert.equal(tokens[1].raw, "'it''s'");
  assert.deepEqual(parseSource("'var'; 'not'; '?';").body.map((statement) => statement.expression.value), ["var", "not", "?"]);
});

test("tokenizes decimal hexadecimal binary and exponent numbers", () => {
  const tokens = tokenize("0 42 0xff 0XCAFE 0b101 0B11 1.25 1e3 1E-2", filename);
  assert.deepEqual(tokens.filter((token) => token.type === "number").map((token) => token.value), ["0", "42", "0xff", "0XCAFE", "0b101", "0B11", "1.25", "1e3", "1E-2"]);
  assert.deepEqual(expression("[0xff, 0b101, 1.25, 1e3, 1E-2]").items.map((item) => item.value.value), [255, 5, 1.25, 1000, 0.01]);
  assert.equal(expression("-0x10 + +2").left.operator, "-");
  assert.equal(expression("-0x10 + +2").left.argument.value, 16);
});

test("tokenizes time and both regex delimiters plus dollar strings", () => {
  const tokens = tokenize("@'2020-01-02 03:04:05' @\"now\" /a+/gi %a\\s+b%im $'x'x", filename);
  assert.deepEqual(tokens.filter((token) => token.type === "time").map((token) => token.value), ["2020-01-02 03:04:05", "now"]);
  const regexes = expression("[/a+/gi, %a\\s+b%im, $'x'x]").items.map((item) => item.value);
  assert.deepEqual(regexes, [
    { kind: "regex", source: "a+", flags: "gi", loc: regexes[0].loc },
    { kind: "regex", source: "a\\s+b", flags: "im", loc: regexes[1].loc },
    { kind: "regex", source: "x", flags: "x", loc: regexes[2].loc },
  ]);
});

test("distinguishes division from regex by expression context", () => {
  assert.equal(expression("8 / 2 / 2").operator, "/");
  assert.equal(expression("8 / 2 / 2").left.operator, "/");
  assert.equal(parseSource("if /x/ then 1; end if").body[0].branches[0].condition.kind, "regex");
  assert.equal(parseSource("var r = /x/i").body[0].value.kind, "regex");
  assert.equal(expression("not /x/ =~ 'x'").argument.kind, "binary");
});

test("tokenizes Unicode names built-in names and long operators", () => {
  const tokens = tokenize("中文_2 @ $x @@ a?.b?[0]?() x->y a+=b a<<b a>=b a!=b a<>b a=~b a!~b ?. ?: ?,", filename);
  assert.deepEqual(values(tokens), ["中文_2", "@", "$x", "@@", "a", "?.", "b", "?", "[", "0", "]", "?", "(", ")", "x", "->", "y", "a", "+=", "b", "a", "<<", "b", "a", ">=", "b", "a", "!=", "b", "a", "<>", "b", "a", "=~", "b", "a", "!~", "b", "?.", "?:", "?,"]);
  assert.deepEqual(tokenize("n.+2 n . + 2", filename).filter((token) => token.type === "operator").map((token) => token.value), [".+", "+"]);
  assert.equal(expression("中文_2 + $x + @@").left.left.name, "中文_2");
});

test("parses var assignment calls output use and jump statements", () => {
  const program = parseSource("var a; var b = 2; a = 3; a += b; foo(1); ?. a; ?: b; ?, a; ? a; return; raise 'x'; exit; next; exit when a > 0; next when a < 0; use 'm.fun' as m;");
  assert.equal(program.filename, filename);
  assert.equal(program.body[0].kind, "variable");
  assert.equal("value" in program.body[0], false);
  assert.equal(program.body[2].expression.kind, "assignment");
  assert.equal(program.body[3].expression.operator, "+=");
  assert.deepEqual(program.body.filter((statement) => statement.kind === "output").map((statement) => statement.punctuation), [".", ":", ",", ""]);
  assert.deepEqual(program.body.filter((statement) => statement.kind === "jump").map((statement) => statement.jump), ["return", "raise", "exit", "next", "exit", "next"]);
  assert.deepEqual(program.body.at(-1), { kind: "use", path: "m.fun", alias: "m", loc: program.body.at(-1).loc });
});

test("parses if elsif else in end and brace forms", () => {
  const statement = parseSource("if a then 1; elsif b then 2; elsif c then 3; else 4; end if;").body[0];
  assert.equal(statement.kind, "if");
  assert.equal(statement.branches.length, 3);
  assert.equal(statement.elseBody[0].expression.value, 4);
  const braced = parseSource("if a {1} elsif b {2} else {3}; if c {4};").body;
  assert.equal(braced.length, 2);
  assert.equal(braced[0].branches.length, 2);
  assert.equal(braced[1].branches[0].body[0].expression.value, 4);
});

test("parses case when and else branches", () => {
  const statement = parseSource("case value is when 1 do 10; when [2, 3] do 20; else 30; end case;").body[0];
  assert.equal(statement.kind, "case");
  assert.equal(statement.value.name, "value");
  assert.deepEqual(statement.branches.map((branch) => branch.body[0].expression.value), [10, 20]);
  assert.equal(statement.elseBody[0].expression.value, 30);
});

test("parses while loop and numeric for", () => {
  const body = parseSource("while ready do next; end do; loop exit; end loop; for i = 1 to 9 step 2 loop 10; end loop; for j = 9 to 1 do 20; end do;").body;
  assert.equal(body[0].kind, "while");
  assert.equal(body[1].kind, "loop");
  assert.deepEqual(body[2].mode, "numeric");
  assert.deepEqual(body[2].variables, ["i"]);
  assert.equal(body[2].from.value, 1);
  assert.equal(body[2].to.value, 9);
  assert.equal(body[2].step.value, 2);
  assert.equal(body[3].mode, "numeric");
  assert.equal("step" in body[3], false);
});

test("parses every for-in variable shape including k:v,j", () => {
  const body = parseSource("for i in xs do 1; end do; for i,j in xs loop 2; end loop; for k:v in xs do 3; end do; for k:v,j in xs do 4; end do;").body;
  assert.deepEqual(body.map((statement) => statement.mode), ["in", "in", "in", "in"]);
  assert.deepEqual(body.map((statement) => statement.variables), [["i"], ["i", "j"], ["k", "v"], ["k", "v", "j"]]);
  assert.ok(body.every((statement) => statement.iterable.kind === "identifier"));
});

test("parses try except finally and jump conditions", () => {
  const statement = parseSource("try raise 'x'; except ?. @; finally cleanup(); end try;").body[0];
  assert.equal(statement.kind, "try");
  assert.equal(statement.body[0].jump, "raise");
  assert.equal(statement.exceptBody[0].kind, "output");
  assert.equal(statement.finallyBody[0].expression.kind, "call");
  assert.equal("exceptBody" in parseSource("try 1; finally 2; end try;").body[0], false);
});

test("parses function declarations and all function expression forms", () => {
  const program = parseSource("fun add(a,b) return a+b; end fun; var f = fun(a){return a}; var g = fun named(a){return a}; var h = a -> a*2; var p = (a,b) -> a+b; var block = {1}; var params = (x){x};");
  assert.deepEqual(program.body[0].params, ["a", "b"]);
  assert.equal(program.body[0].kind, "function");
  assert.equal(program.body[1].value.kind, "function");
  assert.equal("name" in program.body[1].value, false);
  assert.equal(program.body[2].value.name, "named");
  assert.deepEqual(program.body[3].value.params, ["a"]);
  assert.equal(program.body[3].value.body[0].expression.operator, "*");
  assert.deepEqual(program.body[4].value.params, ["a", "b"]);
  assert.deepEqual(program.body[5].value.params, []);
  assert.deepEqual(program.body[6].value.params, ["x"]);
});

test("represents var-function shorthand and curried named calls in the existing AST", () => {
  const program = parseSource("var error() = 1 / 0; var m = fun mul(3);");
  assert.equal(program.body[0].value.kind, "function");
  assert.equal(program.body[0].value.name, "error");
  assert.equal(program.body[0].value.body[0].expression.operator, "/");
  assert.equal(program.body[1].value.kind, "call");
  assert.equal(program.body[1].value.callee.name, "mul");
  assert.equal(program.body[1].value.args[0].value.value, 3);
});

test("parses classes inheritance parameters and methods", () => {
  const program = parseSource("class Base(x) var v = x; end class; class Child = Base(x) fun get(){return v;} end class; class Other = ns.Base() end class;");
  assert.equal(program.body[0].kind, "class");
  assert.deepEqual(program.body[0].params, ["x"]);
  assert.equal("base" in program.body[0], false);
  assert.equal(program.body[1].base.name, "Base");
  assert.deepEqual(program.body[1].params, ["x"]);
  assert.equal(program.body[1].body[0].kind, "function");
  assert.equal(program.body[2].base.kind, "member");
  assert.equal(program.body[2].base.property, "Base");
});

test("parses arrays named maps string keys trailing commas and new", () => {
  const array = expression("[1, key: 2, 'str key': 3, fn: a -> a,]");
  assert.equal(array.kind, "array");
  assert.deepEqual(array.items.map((item) => item.key), [undefined, "key", "str key", "fn"]);
  assert.equal(array.items[3].value.kind, "function");
  const mapped = expression("new [a: 1, b: 2]");
  assert.equal(mapped.kind, "unary");
  assert.equal(mapped.operator, "new");
  assert.equal(mapped.argument.items.length, 2);
});

test("parses named arguments var references and chained postfix access", () => {
  const call = expression("obj.method(1, name: 2, var item).child[0]?.value?");
  assert.equal(call.kind, "member");
  assert.equal(call.optional, true);
  assert.equal(call.object.kind, "index");
  assert.equal(call.object.optional, true);
  assert.equal(call.object.object.optional, undefined);
  assert.equal(call.object.object.kind, "member");
  const inner = call.object.object.object;
  assert.equal(inner.kind, "call");
  assert.equal(inner.callee.kind, "member");
  assert.equal(inner.args[1].name, "name");
  assert.equal(inner.args[2].byReference, true);
  assert.equal("name" in inner.args[2], false);
  assert.equal(inner.args[2].value.kind, "identifier");
});

test("parses optional identifiers members indexes and forced dot index", () => {
  assert.equal(expression("missing?").optional, true);
  const member = expression("obj?.item?");
  assert.equal(member.kind, "member");
  assert.equal(member.optional, true);
  const index = expression("obj?['item']");
  assert.equal(index.kind, "index");
  assert.equal(index.optional, true);
  assert.equal(expression("obj.['item']").kind, "index");
  assert.equal(expression("obj.'str key'").property, "str key");
  assert.equal(expression("obj.'+'").property, "+");
  assert.equal(expression("obj.'+'").kind, "member");
});

test("uses official arithmetic power and pipeline precedence", () => {
  const sum = expression("1 + 2 * 3");
  assert.equal(sum.operator, "+");
  assert.equal(sum.right.operator, "*");
  const power = expression("2 ^ 3 ^ 2");
  assert.equal(power.operator, "^");
  assert.equal(power.left.operator, "^");
  const pipeMultiply = expression("2 * 3 | twice");
  assert.equal(pipeMultiply.operator, "|");
  assert.equal(pipeMultiply.left.operator, "*");
  const pipePower = expression("2 ^ 3 | twice");
  assert.equal(pipePower.operator, "|");
  assert.equal(pipePower.left.operator, "^");
});

test("uses official bitwise shift concat comparison and logical precedence", () => {
  assert.equal(expression("1 + 2 << 3").operator, "+");
  assert.equal(expression("1 + 2 << 3").right.operator, "<<");
  assert.equal(expression("1 bit and 3 << 2").operator, "<<");
  assert.equal(expression("1 bit and 3 << 2").left.operator, "bit and");
  assert.equal(expression("'a' & 1 + 2").operator, "&");
  assert.equal(expression("not 1 = 2 and true").operator, "and");
  assert.equal(expression("not 1 = 2 and true").left.operator, "not");
  assert.equal(expression("bit not 1 + 2").operator, "+");
  assert.equal(expression("bit not 1 + 2").left.operator, "bit not");
  assert.equal(expression("true or false xor false").operator, "xor");
  assert.equal(expression("true or false xor false").left.operator, "or");
});

test("distinguishes assignment statements from equality expressions", () => {
  const assignment = expression("a = b + 1");
  assert.equal(assignment.kind, "assignment");
  assert.equal(assignment.target.name, "a");
  assert.equal(assignment.value.operator, "+");
  const condition = parseSource("if a = b then 1; end if;").body[0].branches[0].condition;
  assert.equal(condition.kind, "binary");
  assert.equal(condition.operator, "=");
  assert.equal(expression("@ = i <= 1000").value.operator, "<=");
  assert.equal(expression("obj['x'] *= 2").kind, "assignment");
});

test("parses override operators at one precedence level", () => {
  const statement = expression("n .+ 2 .* 3");
  assert.equal(statement.operator, ".*");
  assert.equal(statement.left.operator, ".+");
  assert.equal(expression("n ./ 2").operator, "./");
  assert.equal(expression("n .% 2").operator, ".%");
  assert.equal(expression("n .+ 2 * 3").operator, "*");
  assert.equal(expression("n .+ 2 * 3").left.operator, ".+");
  assert.equal(expression("n .+ 2 ^ 3").operator, "^");
});

test("keeps source locations on tokens AST nodes and EOF", () => {
  const source = "var x = 1;\r\n  x + 2";
  const tokens = tokenize(source, filename);
  assert.deepEqual(tokens[0].loc, { line: 1, column: 1, offset: 0 });
  assert.deepEqual(tokens.at(-1).loc, { line: 2, column: 8, offset: source.length });
  const binary = parse(tokens, filename).body[1].expression;
  assert.deepEqual(binary.loc, { line: 2, column: 3, offset: source.indexOf("x +") });
});

test("reports lexical errors as FunError parse with precise loc", () => {
  for (const source of ["'unterminated", "#unterminated block\n#* no end", "0x", "1e+", "\u0001"]) {
    parseError(source);
  }
  const source = "var x = 1;\n  'unterminated";
  assert.throws(() => tokenize(source, filename), (error) => {
    assert.ok(error instanceof FunError);
    assert.equal(error.kind, "parse");
    assert.deepEqual(error.loc, { line: 2, column: 3, offset: source.indexOf("'") });
    return true;
  });
});

test("reports parser errors as FunError parse with precise loc", () => {
  const source = "var x =\n  ;";
  assert.throws(() => parseSource(source), (error) => {
    assert.ok(error instanceof FunError);
    assert.deepEqual(error.loc, { line: 2, column: 3, offset: source.indexOf(";") });
    return true;
  });
  parseError("if true then 1;");
  parseError("case 1 is end case;");
  parseError("for i = 1 2 do 3; end do;");
  parseError("fun f(a b) end fun;");
  parseError("1 += 2;");
  const chained = "1 < 2 < 3";
  assert.doesNotThrow(() => parseSource(chained));
});

test("accepts empty input and synthesizes EOF when needed", () => {
  assert.deepEqual(parseSource(""), { kind: "program", body: [], filename });
  assert.deepEqual(parse([], filename), { kind: "program", body: [], filename });
});

test("parses the official core demo corpus", () => {
  const names = [
    "all.fun", "assign.fun", "calc.fun", "case.fun", "class-base.fun", "class-op.fun", "class-sub.fun", "class.fun",
    "fun-default.fun", "fun-named.fun", "fun-ref.fun", "fun.fun", "fun2-anon.fun", "fun2-closure.fun", "fun2-currying.fun",
    "if.fun", "loop-for-in.fun", "loop-for.fun", "loop-while.fun", "loop.fun", "object.fun", "regex-adv.fun", "set-named.fun",
    "set.fun", "try.fun", "type.fun", "use.fun",
  ];
  for (const name of names) {
    const source = fs.readFileSync(new URL(`../../demo/${name}`, import.meta.url), "utf8");
    const program = parseSource(source, name);
    assert.equal(program.filename, name);
    assert.ok(program.body.length > 0, name);
  }
});
