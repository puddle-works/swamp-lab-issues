/**
 * Tests of the real behaviour, with a stand-in for the swamp command and
 * made-up issues. Nothing here reaches swamp.club.
 *
 * @module
 */
import {
  assert,
  assertEquals,
  assertRejects,
  assertStringIncludes,
} from "jsr:@std/assert@1.0.19";
import type { Reply, Swamp } from "./_lib/cli.ts";
import { type Item, model, ResultSchema, run } from "./swamp_lab_issues.ts";

const NOW = new Date("2026-12-22T15:00:00Z");
const EMAIL = "someone@example.com";
const BODY = "BODY-NEVER-KEPT";
const COMMENT = "COMMENT-NEVER-KEPT";
const NOT_LOGGED_IN =
  "swamp is not logged in. Run swamp auth login, then ask again.";
const CUT =
  "The Lab returns only its newest 200 issues, and all of them are from today, so some of yours may be missing.";

interface Fake {
  number: number;
  title?: string;
  type?: string;
  status?: string;
  author?: string | null;
  createdAt?: string;
  assignees?: string[];
  /** The author of each comment. */
  comments?: string[];
}

const ok = (value: unknown): Reply => ({
  ok: true,
  stdout: JSON.stringify(value),
});
const row = (i: Fake) => ({
  number: i.number,
  title: i.title ?? `Issue ${i.number}`,
  type: i.type ?? "bug",
  status: i.status ?? "open",
  author: i.author === undefined ? "alice" : i.author,
  createdAt: i.createdAt ?? "2026-12-22T10:00:00.000Z",
  updatedAt: "2026-12-22T11:00:00.000Z",
  url: `https://swamp-club.com/lab/${i.number}`,
});
const full = (i: Fake) => ({
  ...row(i),
  body: BODY,
  assignees: i.assignees ?? [],
  commentCount: (i.comments ?? []).length,
  comments: (i.comments ?? []).map((author) => ({
    author,
    body: COMMENT,
    createdAt: "2026-12-22T11:00:00.000Z",
  })),
});

/** An issue of somebody else's from yesterday, so that the search is complete. */
const OLDER: Fake = {
  number: 1,
  author: "bob",
  createdAt: "2026-12-21T10:00:00Z",
};

/** A stand-in for swamp: `over` replaces the answer of a command. */
function lab(
  issues: Fake[],
  over: Record<string, Reply | "hang"> = {},
  total = 4940,
) {
  const calls: string[] = [];
  let stopped = 0;
  const swamp: Swamp = (args, signal) => {
    const line = args.join(" ");
    calls.push(line);
    const given = over[line];
    if (given === "hang") {
      return new Promise((resolve) => {
        const stop = () => {
          stopped++;
          resolve({ ok: false, why: "timeout" });
        };
        if (signal.aborted) stop();
        else signal.addEventListener("abort", stop, { once: true });
      });
    }
    if (given) return Promise.resolve(given);
    if (line === "auth whoami --json") {
      return Promise.resolve(
        ok({ authenticated: true, id: "x", username: "alice", email: EMAIL }),
      );
    }
    if (line === "issue search --limit 200 --json") {
      return Promise.resolve(ok({ issues: issues.map(row), total }));
    }
    const n = Number(/^issue get (\d+) --json$/.exec(line)?.[1]);
    const found = issues.find((i) => i.number === n);
    assert(found, `unexpected command: ${line}`);
    return Promise.resolve(ok(full(found)));
  };
  return { swamp, calls, stopped: () => stopped };
}

const ask = (
  swamp: Swamp,
  more: { now?: Date; timeZone?: string; limitMs?: number } = {},
) => run({}, {}, { swamp, now: NOW, timeZone: "UTC", ...more });
const texts = (items: Item[]) => items.map((i) => i.text);
const WHOAMI = "auth whoami --json";
const SEARCH = "issue search --limit 200 --json";

Deno.test("AC1: each issue raised today has its number, title, type, status, assignees and comment count", async () => {
  const { swamp } = lab([
    { number: 103, title: "Search drops the last page" },
    {
      number: 102,
      title: "Add a date filter",
      type: "feature",
      status: "triaged",
      assignees: ["bob", "carol"],
      comments: ["system", "bob", "alice"],
    },
    {
      number: 101,
      title: "Third",
      status: "in_progress",
      assignees: ["bob"],
      comments: ["system", "bob"],
    },
    { number: 100, title: "Fourth", assignees: ["bob", "carol", "dan"] },
    OLDER,
  ]);
  const items = await ask(swamp);
  assertEquals(texts(items), [
    "#103 Search drops the last page: bug, open, unassigned, no comments",
    "#102 Add a date filter: feature, triaged, assigned to bob and carol, 2 comments",
    "#101 Third: bug, in_progress, assigned to bob, 1 comment",
    "#100 Fourth: bug, open, assigned to bob, carol and dan, no comments",
  ]);
  assertEquals(items[1], {
    kind: "issue",
    number: 102,
    title: "Add a date filter",
    type: "feature",
    status: "triaged",
    assignees: ["bob", "carol"],
    comments: 2,
    url: "https://swamp-club.com/lab/102",
    text:
      "#102 Add a date filter: feature, triaged, assigned to bob and carol, 2 comments",
  });
});

Deno.test("AC1: comments the Lab adds itself are left out of the count", async () => {
  const { swamp } = lab([
    { number: 101, comments: ["system"] },
    { number: 100, comments: ["system", "system", "bob"] },
    OLDER,
  ]);
  assertEquals(
    (await ask(swamp)).map((i) => i.kind === "issue" && i.comments),
    [0, 1],
  );
});

Deno.test("AC3: other people's issues are never listed, nor looked up", async () => {
  const { swamp, calls } = lab([
    { number: 105, author: "bob" },
    { number: 104, author: "Alice" },
    { number: 103, author: "alice2" },
    { number: 102, author: null },
    { number: 101 },
    OLDER,
  ]);
  assertEquals(texts(await ask(swamp)).length, 1);
  assertEquals(calls, [WHOAMI, SEARCH, "issue get 101 --json"]);
});

/** Only the first of two issues raised a second apart is from today. */
async function assertMidnight(
  timeZone: string,
  now: string,
  today: string,
  yesterday: string,
) {
  const { swamp } = lab([
    { number: 101, createdAt: today },
    { number: 100, createdAt: yesterday },
  ]);
  const items = await ask(swamp, { now: new Date(now), timeZone });
  assertEquals(items.map((i) => i.kind === "issue" && i.number), [101]);
}

Deno.test("AC3: today starts at midnight in Europe/London", () =>
  assertMidnight(
    "Europe/London",
    "2026-07-15T09:00:00Z",
    "2026-07-14T23:00:00Z",
    "2026-07-14T22:59:59Z",
  ));

Deno.test("AC3: today starts at midnight in America/Los_Angeles", () =>
  assertMidnight(
    "America/Los_Angeles",
    "2026-12-23T02:00:00Z",
    "2026-12-22T08:00:00Z",
    "2026-12-22T07:59:59Z",
  ));

Deno.test("AC3: today starts at midnight in Asia/Kolkata", () =>
  assertMidnight(
    "Asia/Kolkata",
    "2026-12-21T20:00:00Z",
    "2026-12-21T18:30:00Z",
    "2026-12-21T18:29:59Z",
  ));

Deno.test("AC4: no issues today gives no items", async () => {
  const { swamp, calls } = lab([
    { number: 101, author: "bob" },
    { number: 100, createdAt: "2026-12-21T23:59:59Z" },
  ]);
  assertEquals(await ask(swamp), []);
  assertEquals(calls, [WHOAMI, SEARCH]);
});

Deno.test("AC5: not logged in is said in words, and nothing more is looked up", async () => {
  const out: Reply = { ok: false, why: "signed-out" };
  for (
    const over of [
      { [WHOAMI]: out },
      { [WHOAMI]: out, [SEARCH]: "hang" as const },
      { [SEARCH]: out },
      { [WHOAMI]: out, [SEARCH]: out },
    ] as Record<string, Reply | "hang">[]
  ) {
    const { swamp, calls } = lab([{ number: 101 }, OLDER], over);
    assertEquals(await ask(swamp), [{
      kind: "notice",
      about: "signed-out",
      text: NOT_LOGGED_IN,
    }]);
    assertEquals(calls, [WHOAMI, SEARCH]);
  }
});

const crowd = (author: (n: number) => string): Fake[] =>
  Array.from({ length: 200 }, (_, i) => ({
    number: 1200 - i,
    author: author(i),
    createdAt: "2026-12-22T10:00:00Z",
  }));

Deno.test("AC6: a search that may be cut short is said after the list", async () => {
  const { swamp } = lab(crowd((i) => i < 2 ? "alice" : "bob"));
  assertEquals(texts(await ask(swamp)), [
    "#1200 Issue 1200: bug, open, unassigned, no comments",
    "#1199 Issue 1199: bug, open, unassigned, no comments",
    CUT,
  ]);
});

Deno.test("AC6: a search that may be cut short never means no issues", async () => {
  const { swamp } = lab(crowd(() => "bob"));
  assertEquals(await ask(swamp), [{
    kind: "notice",
    about: "may-be-cut",
    text: CUT,
  }]);
});

Deno.test("AC6: nothing is said when the search reaches yesterday, or the Lab holds no more", async () => {
  const reaches = crowd(() => "bob");
  reaches[199].createdAt = "2026-12-21T23:59:59Z";
  assertEquals(await ask(lab(reaches).swamp), []);
  assertEquals(await ask(lab(crowd(() => "bob"), {}, 200).swamp), []);
});

const UNREAD =
  "#101 Issue 101: bug, open; its assignees and comments could not be read";

/** Issue 101 is listed without details, and the ones around it in full. */
async function assertStillListed(reply: Reply | "hang") {
  const { swamp } = lab(
    [{ number: 102 }, { number: 101 }, { number: 100 }, OLDER],
    { "issue get 101 --json": reply },
  );
  const items = await ask(swamp, { limitMs: 200 });
  assertEquals(texts(items), [
    "#102 Issue 102: bug, open, unassigned, no comments",
    UNREAD,
    "#100 Issue 100: bug, open, unassigned, no comments",
  ]);
  assert(items[1].kind === "issue");
  assertEquals([items[1].assignees, items[1].comments], [null, null]);
}

Deno.test("AC7: an issue whose details fail is still listed", () =>
  assertStillListed({ ok: false, why: "failed" }));

Deno.test("AC7: an issue whose details never answers is still listed", () =>
  assertStillListed("hang"));

Deno.test("AC7: an issue whose details is not JSON is still listed", () =>
  assertStillListed({ ok: true, stdout: "oops" }));

Deno.test("AC7: an issue whose details has another shape is still listed", () =>
  assertStillListed(ok({ number: 101, assignees: "bob" })));

Deno.test("AC7: an issue whose details is about another issue is still listed", () =>
  assertStillListed(ok(full({ number: 7 }))));

Deno.test("many issues are looked up six at a time and keep their order", async () => {
  const issues = Array.from({ length: 25 }, (_, i) => ({ number: 125 - i }));
  const { swamp } = lab([...issues, OLDER]);
  let busy = 0;
  let most = 0;
  const items = await ask(async (args, signal) => {
    if (args[1] === "get") {
      most = Math.max(most, ++busy);
      await new Promise((r) => setTimeout(r, Number(args[2]) % 5));
      busy--;
    }
    return await swamp(args, signal);
  });
  assertEquals(
    items.map((i) => i.kind === "issue" && i.number),
    issues.map((i) => i.number),
  );
  assertEquals(most, 6);
});

for (
  const [name, over, message] of [
    [
      "swamp can't reach the Lab",
      { [SEARCH]: { ok: false, why: "failed" } },
      "The Lab's issues could not be read.",
    ],
    [
      "swamp can't say who is logged in",
      { [WHOAMI]: { ok: false, why: "failed" } },
      "swamp could not say who is logged in.",
    ],
    [
      "whoami never answers",
      { [WHOAMI]: "hang" },
      "swamp.club did not answer in time.",
    ],
    [
      "the search never answers",
      { [SEARCH]: "hang" },
      "swamp.club did not answer in time.",
    ],
    [
      "swamp is missing",
      { [WHOAMI]: { ok: false, why: "missing" } },
      "The swamp command was not found.",
    ],
    [
      "whoami is not JSON",
      { [WHOAMI]: { ok: true, stdout: `oops ${EMAIL}` } },
      "swamp could not say who is logged in.",
    ],
    [
      "whoami has no username",
      { [WHOAMI]: ok({ authenticated: true, email: EMAIL }) },
      "swamp could not say who is logged in.",
    ],
    [
      "the search has another shape",
      { [SEARCH]: ok({ issues: [{ number: "1" }], total: 1 }) },
      "The Lab's issues could not be read.",
    ],
    [
      "a date can't be read",
      {
        [SEARCH]: ok({
          issues: [{ ...row({ number: 5 }), createdAt: "soon" }],
          total: 1,
        }),
      },
      "The Lab's issues could not be read.",
    ],
    [
      "the Lab is empty",
      { [SEARCH]: ok({ issues: [], total: 0 }) },
      "The Lab's issues could not be read.",
    ],
  ] as [string, Record<string, Reply | "hang">, string][]
) {
  Deno.test(`when ${name}, the run fails in plain words, never "no issues"`, async () => {
    const { swamp } = lab([{ number: 101 }, OLDER], over);
    const error = await assertRejects(
      () => ask(swamp, { limitMs: 100 }),
      Error,
      message,
    );
    assert(!`${error.message}${error.stack}${error.cause}`.includes(EMAIL));
  });
}

Deno.test("what is still running when the run ends is stopped", async () => {
  const late = lab([{ number: 101 }, OLDER], {
    [WHOAMI]: "hang",
    [SEARCH]: "hang",
  });
  const started = Date.now();
  await assertRejects(() => ask(late.swamp, { limitMs: 100 }));
  assertEquals(late.stopped(), 2);
  assert(Date.now() - started < 2000);

  const failed = lab([{ number: 101 }, OLDER], {
    [WHOAMI]: { ok: false, why: "failed" },
    [SEARCH]: "hang",
  });
  await assertRejects(() => ask(failed.swamp));
  assertEquals(failed.stopped(), 1);
});

Deno.test("names and titles can't do anything where they are shown", async () => {
  const { swamp } = lab([
    {
      number: 101,
      title: "a\nb \u202E${{ vault.get(x) }} {text}",
      assignees: ["b\u200Bob"],
    },
    { number: 100, title: "x".repeat(300) },
    OLDER,
  ]);
  const items = await ask(swamp);
  assertEquals(
    items[0].text,
    "#101 a b $ {{ vault.get(x) }} {text}: bug, open, assigned to bob, no comments",
  );
  assertStringIncludes(items[1].text, `${"x".repeat(200)}…: bug`);
});

/** Runs the method as swamp does and gives what it wrote. */
async function written(items: Item[]) {
  const writes: Record<string, unknown>[] = [];
  const { behaviour } = await import("./swamp_lab_issues.ts");
  const real = behaviour.run;
  behaviour.run = () => Promise.resolve(items);
  try {
    await model.methods.run.execute({}, {
      globalArgs: {},
      writeResource: (_spec, name, data) => {
        writes.push(data);
        return Promise.resolve({ name });
      },
    });
  } finally {
    behaviour.run = real;
  }
  return ResultSchema.parse(writes[0]);
}

Deno.test("the answer kept for the recipe is one entry with every line, or none", async () => {
  const { swamp } = lab([{ number: 102 }, { number: 101 }, OLDER]);
  const items = await ask(swamp);
  assertEquals((await written(items)).answer, [{
    text: `${items[0].text}\n${items[1].text}`,
  }]);
  assertEquals((await written([])).answer, []);
});

Deno.test("no email, body or comment text is kept", async () => {
  const { swamp } = lab([
    { number: 101, comments: ["system", "bob"] },
    OLDER,
  ]);
  const kept = JSON.stringify(await written(await ask(swamp)));
  for (const text of [EMAIL, BODY, COMMENT]) assert(!kept.includes(text), text);
});
