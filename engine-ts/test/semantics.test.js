import assert from "node:assert/strict";
import test from "node:test";
import { runSource } from "../dist/index.js";

const quiet = { print() {}, error() {} };
const output = (source) => runSource(source, "<semantics>", quiet).stdout.replace(/\r\n?/g, "\n");

test("new maps distinguish ordinary and forced indexes and fold member case", () => {
  assert.equal(output("var m = new ['1': 'one']; ?. m['1'] = nil; ?. m.['1']; ?. m.NAME;"), "True\none\n\n");
  assert.equal(output("var Foo = 1; var m = new [name: 'Ada']; ?. foo; ?. m.NAME; ?. 'Hi'.UPPER();"), "1\nAda\nHI\n");
});

test("map assignment and numeric key presence work", () => {
  assert.equal(output("var m = new []; m.k += 1; ?. m.k; ?. m.@has('k'); ?. m.@has('no');"), "1\nTrue\nFalse\n");
});

test("for-in exposes named map keys and zero-based indexes", () => {
  assert.equal(output("for k: v, i in [a: 1, b: 2] do ?. k & v & i; end do;"), "a10\nb21\n");
});

test("function result slots persist and bare return uses the current result", () => {
  assert.equal(output("fun f(n) if n > 0 then result = n; end if; end fun; ?. f(1); ?. f(0); fun g() result = 3; return; end fun; ?. g();"), "1\n1\n3\n");
});

test("pipelines insert the left value before the remaining stage expression", () => {
  assert.equal(output("var f = a -> a * 2; var g = a -> a + 3; ?. 1 + 2 | f + 3 | g;"), "12\n");
});

test("time arithmetic uses days and bit-not is unsigned 32-bit", () => {
  assert.equal(output("var a = @'2010-04-09 15:35:15'; var b = @'2010-03-09 15:35:15'; ?. a - b; ?. bit not 0x0f;"), "31\n4294967280\n");
});

test("JSON and FD parsing produce mutable maps", () => {
  assert.equal(output("var m = '{\"a\":1}'.getJson(json: true); m.b = 2; ?. m.@toJson(json: true); var f = 'name Ada'.getJson(fd: true); ?. f.name;"), "{\"a\":1,\"b\":2}\nAda\n");
});

test("regex match objects expose whole and grouped matches", () => {
  assert.equal(output("var m = 'a12'.match(/(\\d+)/); ?. m.@(0); ?. m.@(1); ?. 'a1b22'.replace(/\\d+/g, (x) -> '[' & x.@(0) & ']');"), "12\n12\na[1]b[22]\n");
});

test("class-local method calls stay lexical while this dispatch remains virtual", () => {
  const source = "class A() fun m() result = 'A'; end fun; fun t() result = m() & this.m(); end fun; end class; class B = A() fun m() result = 'B'; end fun; end class; ?. B().t();";
  assert.equal(output(source), "AB\n");
});
