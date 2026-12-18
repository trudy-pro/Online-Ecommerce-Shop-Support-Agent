import { redactText } from "./redact";

/**
 * Safety net for console output we don't write ourselves. Next.js prints
 * unhandled errors in full (`⨯ Error: <message>`), and libraries may print
 * anything. In test and prod, every console call is passed through the same
 * redaction as Sentry events before it reaches Cloud Logging.
 *
 * Our own log lines don't go through console (logger.ts writes to the streams
 * directly), so they're unaffected. They're already safe by construction.
 */

const METHODS = ["log", "info", "warn", "error", "debug", "trace"] as const;

/** An Error as text: type, redacted message, then the stack frames only. */
function formatError(error: Error): string {
  const frames = (error.stack ?? "")
    .split("\n")
    .filter((l) => /^\s+at\s/.test(l))
    .join("\n");
  const head = `${error.name}: ${redactText(error.message)}`;
  return frames ? `${head}\n${frames}` : head;
}

export function redactArg(arg: unknown): unknown {
  if (typeof arg === "string") return redactText(arg);
  if (arg instanceof Error) return formatError(arg);
  if (arg === null || typeof arg !== "object") return arg;
  // Objects and arrays: redact their JSON form. Unserializable ones (circular
  // references) are replaced rather than risk printing their contents.
  try {
    return redactText(JSON.stringify(arg));
  } catch {
    return "[unprintable object]";
  }
}

let installed = false;

/** Wraps console methods once per process. Returns false if already installed. */
export function installConsoleRedaction(target: Console = console): boolean {
  if (installed && target === console) return false;
  for (const method of METHODS) {
    const original = target[method].bind(target);
    target[method] = (...args: unknown[]) => original(...args.map(redactArg));
  }
  if (target === console) installed = true;
  return true;
}
