/**
 * Sweeps MATCH_THRESHOLD from 0.30 to 0.90 over an evaluation set and prints
 * hit rate, fallback accuracy and failing questions per threshold (plan PR 12).
 *
 *   npm run eval:threshold              your set: eval/questions.json + eval/documents/
 *   npm run eval:threshold -- --sample  the made-up sample set that's committed
 *   npm run eval:threshold -- --questions <file.json> --docs <folder>
 *
 * Embeds in memory only; nothing is written to the database. Uses the same AI
 * settings as the app (.env.local): Vertex AI `eu`, or locally GEMINI_API_KEY
 * with made-up documents only. Refuses to run with AI_FAKE=1 (fake vectors
 * would make the numbers meaningless).
 */
import { existsSync } from "node:fs";
import { loadEnvConfig } from "@next/env";

const env_ = process.env as Record<string, string | undefined>;
const nodeEnv = env_.NODE_ENV;
env_.NODE_ENV = "development";
loadEnvConfig(process.cwd(), true, { info: () => {}, error: () => {} }, true);
env_.NODE_ENV = nodeEnv;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const { MATCH_THRESHOLD, TOP_K } = await import("../src/config/assistant");
  const { getServerEnv } = await import("../src/lib/env");
  const { OWN_SET, SAMPLE_SET, runEval, EvalSetError } = await import("../src/lib/eval/run");
  const { formatReport, sweep } = await import("../src/lib/eval/threshold");

  const env = getServerEnv();
  if (env.AI_MODE === "fake") {
    console.error("AI_FAKE=1 is set: fake vectors would make these numbers meaningless. Unset it in .env.local and try again.");
    process.exit(1);
  }

  const set = process.argv.includes("--sample")
    ? SAMPLE_SET
    : { questionsPath: arg("--questions") ?? OWN_SET.questionsPath, docsDir: arg("--docs") ?? OWN_SET.docsDir };
  if (!existsSync(set.questionsPath) || !existsSync(set.docsDir)) {
    console.error(
      `Missing ${set.questionsPath} or ${set.docsDir}.\n` +
        "Put your made-up documents in eval/documents/ and your questions in eval/questions.json\n" +
        "(see eval/README.md), or try the sample set: npm run eval:threshold -- --sample",
    );
    process.exit(1);
  }

  console.log(`AI mode: ${env.AI_MODE}${env.AI_MODE === "gemini-api-key" ? " (made-up documents only)" : ` (location ${env.GOOGLE_CLOUD_LOCATION})`}`);
  console.log(`Set: ${set.questionsPath} + ${set.docsDir}/  ·  top ${TOP_K}\n`);
  try {
    const data = await runEval(set, (step) => console.log(`  ${step}…`));
    console.log(`\n${data.questions.length} questions, ${data.fileCount} files, ${data.chunkCount} chunks.\n`);
    console.log(formatReport(data.questions, data.scored, sweep(data.questions, data.scored, TOP_K), MATCH_THRESHOLD));
  } catch (error) {
    if (error instanceof EvalSetError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}

main().catch((error: Error) => {
  console.error(`Evaluation failed: ${error.name}${"code" in error ? ` (${String(error.code)})` : ""}`);
  process.exit(1);
});
