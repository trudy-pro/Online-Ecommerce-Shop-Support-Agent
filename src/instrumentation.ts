// Runs once when a Next.js server starts. A bad environment stops the process,
// so Cloud Run sees a failed revision instead of a "healthy" server that
// answers every request with 500.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { getServerEnv, EnvError } = await import("./lib/env");
    try {
      getServerEnv();
    } catch (e) {
      if (e instanceof EnvError) {
        console.error(e.message); // variable names only, never values
        process.exit(1);
      }
      throw e;
    }
  }
}
