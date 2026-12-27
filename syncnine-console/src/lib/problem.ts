/**
 * Writes a problem to the Worker's log as an object, so Cloudflare can filter by its parts. Say what failed and the
 * error's code, never a name, a phone number, a message or a key.
 */
export function logProblem(problem: string, details: Record<string, string | number | undefined> = {}) {
  console.error({ app: "syncnine-console", problem, ...details });
}
