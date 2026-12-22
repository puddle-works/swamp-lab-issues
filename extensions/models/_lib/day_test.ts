import { assertEquals, assertNotEquals } from "jsr:@std/assert@1.0.19";
import { dayOf } from "./day.ts";

const at = (iso: string, zone: string) => dayOf(new Date(iso), zone);

Deno.test("a day is the date where the computer is, not the UTC one", () => {
  // Summer time in London: midnight is 23:00 UTC.
  assertEquals(at("2026-07-14T22:59:59.999Z", "Europe/London"), "2026-07-14");
  assertEquals(at("2026-07-14T23:00:00.000Z", "Europe/London"), "2026-07-15");
  assertEquals(
    at("2026-12-22T07:59:59Z", "America/Los_Angeles"),
    "2026-12-21",
  );
  assertEquals(
    at("2026-12-22T08:00:00Z", "America/Los_Angeles"),
    "2026-12-22",
  );
  assertEquals(at("2026-12-22T18:29:59Z", "Asia/Kolkata"), "2026-12-22");
  assertEquals(at("2026-12-22T18:30:00Z", "Asia/Kolkata"), "2026-12-23");
});

Deno.test("days compare in order as text, over a year's end too", () => {
  const before = at("2026-12-31T12:00:00Z", "UTC");
  const after = at("2027-01-01T12:00:00Z", "UTC");
  assertNotEquals(before, after);
  assertEquals(before < after, true);
});

Deno.test("with no zone given, the computer's is used", () => {
  const now = new Date(2026, 6, 4, 0, 0, 1);
  assertEquals(dayOf(now), "2026-07-04");
});
