/**
 * Runs the swamp command. Its error text is only looked at, never passed on,
 * since it can say more than an answer should.
 *
 * @module
 */

/** What a command gave: its output, or only the kind of failure. */
export type Reply =
  | { ok: true; stdout: string }
  | { ok: false; why: "signed-out" | "timeout" | "missing" | "failed" };

/** Runs swamp with these arguments until it ends or `signal` stops it. */
export type Swamp = (args: string[], signal: AbortSignal) => Promise<Reply>;

/**
 * Whether what swamp printed says that its login is missing or refused.
 *
 * Any command can be refused with a code. `swamp auth whoami` has no code, only
 * a sentence, and its sentences for this share the words looked for here.
 */
export function signedOut(stderr: string): boolean {
  try {
    const { code, temporary } = JSON.parse(stderr.slice(stderr.indexOf("{")));
    if (code === "auth_gate_blocked") return temporary !== true;
  } catch {
    // Not JSON: the words decide.
  }
  return stderr.includes("Run 'swamp auth login' to ");
}

/** Why a command could not be started. */
export function notStarted(error: unknown): Reply {
  const missing = error instanceof Deno.errors.NotFound;
  return { ok: false, why: missing ? "missing" : "failed" };
}

/** Runs `command` itself, never through a shell, with nothing to read. */
export function swampCli(command = "swamp"): Swamp {
  return async (args, signal) => {
    if (signal.aborted) return { ok: false, why: "timeout" };
    let stop = () => {};
    const stopped = new Promise<"timeout">((resolve) => {
      stop = () => resolve("timeout");
      signal.addEventListener("abort", stop, { once: true });
    });
    try {
      // The signal also sends the command SIGTERM.
      // swamp-quality-ignore deno-command: the Lab is read with three swamp commands that change nothing; arguments are a list, never a shell line
      const output = new Deno.Command(command, {
        args,
        signal,
        stdin: "null",
        stdout: "piped",
        stderr: "piped",
      }).output();
      const result = await Promise.race([output, stopped]);
      if (result === "timeout" || signal.aborted) {
        return { ok: false, why: "timeout" };
      }
      const text = new TextDecoder();
      if (result.success) {
        return { ok: true, stdout: text.decode(result.stdout) };
      }
      return {
        ok: false,
        why: signedOut(text.decode(result.stderr)) ? "signed-out" : "failed",
      };
    } catch (error) {
      return notStarted(error);
    } finally {
      signal.removeEventListener("abort", stop);
    }
  };
}
