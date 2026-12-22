/**
 * Tests of the recipe: what its pattern answers and leaves alone, and that
 * the engine's way of showing a list doesn't cut the answer.
 *
 * @module
 */
import { assertEquals, assertMatch } from "jsr:@std/assert@1.0.19";
import { parse } from "jsr:@std/yaml@1.0.10";
import { answerOf, type Item } from "./swamp_lab_issues.ts";

const file = new URL(
  "../../workflows/workflow-swamp-lab-issues-recipe.yaml",
  import.meta.url,
);
const tag = JSON.parse(
  (parse(await Deno.readTextFile(file)) as {
    tags: { puddlerouterRecipe: string };
  }).tags.puddlerouterRecipe,
);
// As the recipe engine compiles it: the whole turn, in any letter case.
const pattern = new RegExp(`^(?:${tag.pattern})$`, "i");

/** Shows a result as the recipe engine does: at most 20 entries of the list. */
function shown(result: Record<string, unknown>): string {
  const fill = (template: string, from: Record<string, unknown>) =>
    template.replace(/\{([\w.]+)\}/g, (_, key) => String(from[key] ?? ""));
  const list = result[tag.each.path] as Record<string, unknown>[];
  if (list.length === 0) return tag.empty;
  const lines = list.slice(0, 20).map((entry) => fill(tag.each.line, entry));
  if (list.length > 20) lines.push(`… and ${list.length - 20} more`);
  return fill(tag.template, { lines: lines.join("\n") });
}

Deno.test("AC1: the recipe answers the first agreed phrase", () => {
  assertMatch("can you check the samp issues I've rasied today?", pattern);
});

Deno.test("AC2: the recipe answers the second agreed phrase the same way", () => {
  assertMatch("check the swamp issues I raised today", pattern);
});

Deno.test("spelling, letter case and closing punctuation may differ", () => {
  for (
    const text of [
      "Can you check the swamp issues I've raised today?",
      "can you check the swamp issues I’ve raised today",
      "check the swamp issues I have raised today.",
      "CHECK THE SAMP ISSUES I RASIED TODAY",
      "check the swamp issues I raised today ?!",
    ]
  ) assertMatch(text, pattern);
});

Deno.test("other sentences are left alone", () => {
  for (
    const text of [
      "check the github issues I raised today",
      "check the swamp issues I raised yesterday",
      "check the swamp issues I raised today and close them",
      "check the swamp issues raised today",
      "check the swamp issues you raised today",
      "check the swamp issue I raised today",
      "please file the swamp issues I raised today",
      "check the swamps issues I raised today",
      "can you check the swamp issues",
    ]
  ) assertEquals(pattern.test(text), false, text);
});

Deno.test("AC1 and AC6: more than 20 issues and the notice are all shown", () => {
  const items: Item[] = Array.from({ length: 21 }, (_, i) => ({
    kind: "issue",
    number: i,
    title: "{lines}",
    type: "bug",
    status: "open",
    assignees: [],
    comments: 0,
    url: "",
    text: `#${i} {lines} $&`,
  }));
  items.push({
    kind: "notice",
    about: "may-be-cut",
    text: "some may be missing",
  });
  assertEquals(
    shown({ items, answer: answerOf(items) }),
    items.map((i) => i.text).join("\n"),
  );
});

Deno.test("AC4: with no issues the answer is the agreed sentence", () => {
  assertEquals(
    shown({ items: [], answer: answerOf([]) }),
    "You have raised no swamp issues today.",
  );
});

Deno.test("the recipe takes no input and names the agreed request", () => {
  assertEquals(tag.inputs, {});
  assertEquals(tag.dataName, "result");
  assertMatch(tag.source.url, /b203f858-b8c9-4ab2-a76c-f3bb9657d479$/);
  assertEquals(tag.source.version, 2);
});
