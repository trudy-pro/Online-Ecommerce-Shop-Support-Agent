/**
 * Removes personal data and secrets from free text, such as error messages,
 * before it reaches logs or Sentry.
 *
 * Pattern matching can't recognise every piece of personal data, so this is
 * the second line of defence. The first is never putting user text (questions,
 * document text, file names, emails) into error messages or log fields.
 */

const RULES: Array<[RegExp, string]> = [
  // Quoted values: Postgres, zod and most libraries quote the offending input,
  // e.g. Key (file_name)=(salary-2026.pdf) or "jane@example.com".
  [/\(([^()]*)\)=\(([^()]*)\)/g, "($1)=([redacted])"],
  [/"[^"\n]*"/g, '"[redacted]"'],
  [/'[^'\n]*'/g, "'[redacted]'"],
  [/“[^”\n]*”/g, "“[redacted]”"],
  // Secrets and tokens.
  [/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[jwt]"],
  [/\bBearer\s+[\w.~+/=-]+/gi, "Bearer [token]"],
  [/\bsb_(secret|publishable)_[\w-]+/g, "sb_$1_[redacted]"],
  [/\bAIza[\w-]{20,}/g, "[google-api-key]"],
  // Long opaque strings (API keys, session tokens).
  [/\b[A-Za-z0-9+/_-]{32,}={0,2}/g, "[token]"],
  // Contact and network details.
  [/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]"],
  [/\b\d{1,3}(\.\d{1,3}){3}\b/g, "[ip]"],
  [/\b(?:[A-Fa-f0-9]{1,4}:){4,7}[A-Fa-f0-9]{1,4}\b/g, "[ip]"],
  // IBANs.
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,4})?\b/g, "[iban]"],
];

// Card, phone and account numbers: 9+ digits, possibly with spaces, dashes or
// brackets. Dates, times and UUID parts are left alone.
const NUMBER_RUN = /\+?\d[\d ()-]{7,}\d/g;
function redactNumbers(text: string): string {
  return text.replace(NUMBER_RUN, (run) => {
    if (/^\d{4}-\d{2}-\d{2}/.test(run)) return run;
    return (run.match(/\d/g)?.length ?? 0) >= 9 ? "[number]" : run;
  });
}

/** Drops the query string and fragment from a URL, which can carry user input. */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;

export function redactText(text: string): string {
  // Record ids (UUIDs) are safe and useful for debugging: set them aside so no
  // rule below mangles them, and put them back at the end.
  const ids: string[] = [];
  let out = text.replace(UUID, (id) => `\u0000${ids.push(id) - 1}\u0000`);
  // URLs next, so their query strings go before the other rules run.
  out = out.replace(/\bhttps?:\/\/[^\s"'<>]+/g, (u) => stripQuery(u));
  for (const [pattern, replacement] of RULES) out = out.replace(pattern, replacement);
  out = redactNumbers(out);
  return out.replace(/\u0000(\d+)\u0000/g, (_, i: string) => ids[Number(i)] ?? "[id]");
}
