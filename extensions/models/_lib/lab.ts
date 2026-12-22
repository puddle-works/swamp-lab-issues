/**
 * Reads the swamp.club Lab with three swamp commands that change nothing:
 * `auth whoami`, `issue search` and `issue get`.
 *
 * Only the fields named in the schemas are taken from swamp's output. The
 * email that whoami prints, and the text of issues and comments, are dropped
 * as it is parsed.
 *
 * @module
 */
import { z } from "npm:zod@4";
import type { Reply, Swamp } from "./cli.ts";

/** The most issues one search gives, whatever limit is asked for. */
export const SEARCH_LIMIT = 200;
/** How many issues are looked up at once. */
const AT_ONCE = 6;
/** The author of the comments the Lab adds itself. */
const LAB_ITSELF = "system";

const Who = z.object({ username: z.string().min(1) });

const Found = z.object({
  number: z.int().positive(),
  title: z.string(),
  type: z.string(),
  status: z.string(),
  author: z.string().nullish(),
  createdAt: z.string().refine((at) => !Number.isNaN(Date.parse(at))),
  url: z.string(),
});
/** One issue as the search gives it. */
export type Found = z.infer<typeof Found>;

const Search = z.object({
  issues: z.array(Found).min(1),
  total: z.int().nonnegative(),
});
/** The newest issues of the Lab, and how many it holds in all. */
export type Search = z.infer<typeof Search>;

const Full = z.object({
  number: z.int(),
  assignees: z.array(z.string()),
  commentCount: z.int().nonnegative(),
  comments: z.array(z.object({ author: z.string().nullish() })),
});

/** What only `issue get` gives, or nulls when it could not be read. */
export interface Details {
  assignees: string[] | null;
  /** Comments by people: the Lab's own automatic ones are left out. */
  comments: number | null;
}

/** The logged-in user and the newest issues, or that swamp has no login. */
export type Newest = { username: string; search: Search } | "signed-out";

function parse<T>(schema: z.ZodType<T>, reply: Reply): T | undefined {
  if (!reply.ok) return undefined;
  try {
    return schema.safeParse(JSON.parse(reply.stdout)).data;
  } catch {
    return undefined;
  }
}

/** The value in `reply`, or an error that says in plain words what is wrong. */
function need<T>(schema: z.ZodType<T>, reply: Reply, problem: string): T {
  const value = parse(schema, reply);
  if (value !== undefined) return value;
  if (!reply.ok && reply.why === "timeout") {
    throw new Error("swamp.club did not answer in time. Try again later.");
  }
  if (!reply.ok && reply.why === "missing") {
    throw new Error("The swamp command was not found.");
  }
  throw new Error(problem);
}

const isSignedOut = (reply: Reply) => !reply.ok && reply.why === "signed-out";

/** Asks who is logged in and for the newest issues, side by side. */
export async function newest(
  swamp: Swamp,
  signal: AbortSignal,
): Promise<Newest> {
  const asking = swamp(["auth", "whoami", "--json"], signal);
  const searching = swamp(
    ["issue", "search", "--limit", String(SEARCH_LIMIT), "--json"],
    signal,
  );
  const who = await asking;
  // The search works without a login, so this answer decides.
  if (isSignedOut(who)) return "signed-out";
  const { username } = need(Who, who, "swamp could not say who is logged in.");
  const found = await searching;
  if (isSignedOut(found)) return "signed-out";
  const search = need(Search, found, "The Lab's issues could not be read.");
  return { username, search };
}

async function detailsOf(
  number: number,
  swamp: Swamp,
  signal: AbortSignal,
): Promise<Details> {
  const reply = await swamp(["issue", "get", String(number), "--json"], signal);
  const issue = parse(Full, reply);
  if (issue?.number !== number) return { assignees: null, comments: null };
  const automatic = issue.comments.filter((c) => c.author === LAB_ITSELF);
  return {
    assignees: issue.assignees,
    comments: Math.max(0, issue.commentCount - automatic.length),
  };
}

/** The details of each issue, in the order given, a few at a time. */
export async function detailsOfAll(
  numbers: number[],
  swamp: Swamp,
  signal: AbortSignal,
): Promise<Details[]> {
  const details: Details[] = [];
  let next = 0;
  const work = async () => {
    while (next < numbers.length) {
      const i = next++;
      details[i] = await detailsOf(numbers[i], swamp, signal);
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  return details;
}
