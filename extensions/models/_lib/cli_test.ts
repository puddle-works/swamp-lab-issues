import { assert, assertEquals } from "jsr:@std/assert@1.0.19";
import { notStarted, signedOut, swampCli } from "./cli.ts";

const never = new AbortController().signal;

/** Whether `text`, which swamp printed, is taken for a missing login. */
function assertSignedOut(text: string) {
  assertEquals(signedOut(text), true);
  assertEquals(signedOut(`a line before it\n${text}`), true);
  assertEquals(signedOut(`${text}\na line after it`), true);
}

// What swamp printed for each kind of missing or refused login.
Deno.test("AC5: swamp's message for no login means not logged in", () => {
  assertSignedOut(`{
  "error": "Not authenticated. Run 'swamp auth login' to sign in."
}
`);
});

Deno.test("AC5: swamp's message for only a cached identity means not logged in", () => {
  assertSignedOut(
    `{"error": "Not authenticated. auth.json holds identity cached from an earlier SWAMP_API_KEY session but no login key. Run 'swamp auth login' to sign in."}`,
  );
});

Deno.test("AC5: swamp's message for a refused key means not logged in", () => {
  assertSignedOut(`{
  "error": "Stored API key is no longer valid. Run 'swamp auth login' to re-authenticate."
}
`);
});

Deno.test("AC5: swamp's message for a revoked key, from any other command means not logged in", () => {
  assertSignedOut(`{
  "error": "Your swamp-club.com credentials have been revoked.\\n\\n  This can happen if your API key was deleted or your account was\\n  suspended.\\n\\n  Run \`swamp auth login\` to sign in again.",
  "code": "auth_gate_blocked",
  "reason": { "kind": "revoked" },
  "temporary": false
}
`);
});

Deno.test("other failures are not taken for a missing login", () => {
  for (
    const text of [
      "",
      "not json",
      `{"error": "Issue #999999 not found."}`,
      `{"error": "Could not connect to https://swamp-club.com after 6 attempts over 33s: fetch failed"}`,
      `{"error": "Try again later. Run 'swamp auth login' if it lasts.", "code": "auth_gate_blocked", "temporary": true}`,
      `{"error": "Try later. Run \`swamp auth login\` to sign in again.", "code": "auth_gate_blocked", "temporary": true}\na line after it`,
      `{"error": "Rate limited. Sign in with 'swamp auth login' for more."}`,
    ]
  ) assertEquals(signedOut(text), false, text);
});

// These run `sh` in swamp's place.
Deno.test("a command's output comes back whole", async () => {
  const reply = await swampCli("sh")(
    ["-c", "printf 'a é'; echo no >&2"],
    never,
  );
  assertEquals(reply, { ok: true, stdout: "a é" });
});

Deno.test("a failing command gives no error text, only what kind it is", async () => {
  const run = swampCli("sh");
  assertEquals(
    await run(["-c", "echo secret; echo secret >&2; exit 1"], never),
    { ok: false, why: "failed" },
  );
  assertEquals(
    await run(
      ["-c", `echo "Run 'swamp auth login' to sign in." >&2; exit 1`],
      never,
    ),
    { ok: false, why: "signed-out" },
  );
});

Deno.test("a missing command is said to be missing", async () => {
  assertEquals(notStarted(new Deno.errors.NotFound("x")), {
    ok: false,
    why: "missing",
  });
  // The tests may only run `sh`, so any other command can't be started.
  assertEquals(await swampCli("./no-such-swamp")([], never), {
    ok: false,
    why: "failed",
  });
});

Deno.test("a command still running when time is up is stopped", async () => {
  const stop = new AbortController();
  const started = Date.now();
  setTimeout(() => stop.abort(), 100);
  assertEquals(
    await swampCli("sh")(["-c", "exec sleep 20"], stop.signal),
    { ok: false, why: "timeout" },
  );
  assert(Date.now() - started < 5000);
});

Deno.test("a stopped command does nothing more", async () => {
  const sh = swampCli("sh");
  const say = async (script: string) => {
    const reply = await sh(["-c", script], never);
    return reply.ok ? reply.stdout.trim() : reply.why;
  };
  const file = await say("mktemp -u");
  const late = ["-c", `sleep 1; echo late > "${file}"`];
  const look = `if [ -e "${file}" ]; then rm "${file}"; echo late; fi`;

  await sh(late, AbortSignal.timeout(100));
  await new Promise((r) => setTimeout(r, 1500));
  assertEquals(await say(look), "");

  // Left alone, the same command does write the file.
  await sh(late, never);
  assertEquals(await say(look), "late");
});

Deno.test("nothing is started once time is up", async () => {
  assertEquals(
    await swampCli("./no-such-swamp")([], AbortSignal.abort()),
    { ok: false, why: "timeout" },
  );
});
