import { assertEquals } from "jsr:@std/assert@1.0.19";
import { clean } from "./text.ts";

Deno.test("text from the Lab becomes one plain line", () => {
  assertEquals(clean("  a\r\n\tb\u2028c  ", 200), "a b c");
  assertEquals(clean("a\u202Eb\u200Bc\u0007d", 200), "abcd");
  assertEquals(clean("x ${{ vault.get(a) }}", 200), "x $ {{ vault.get(a) }}");
  assertEquals(clean("x $\u200B{{ a }}", 200), "x $ {{ a }}");
  assertEquals(clean("{text} $& {lines}", 200), "{text} $& {lines}");
});

Deno.test("long text is cut by characters, not in the middle of one", () => {
  assertEquals(clean("é".repeat(200), 200), "é".repeat(200));
  assertEquals(clean("🙂".repeat(300), 200), "🙂".repeat(200) + "…");
});
