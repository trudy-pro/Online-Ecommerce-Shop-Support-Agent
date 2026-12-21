/**
 * Scores the assistant's answers with the rubrics in src/lib/eval/rubrics.ts:
 * each question goes through the real chat pipeline, then a judge model
 * scores the answer 0 to 3 per rubric, and code checks sources, the exact
 * not-found reply and amounts.
 *
 *   npm run eval:answers              your set: eval/answers.json + eval/documents/
 *   npm run eval:answers -- --sample  the made-up sample set that's committed
 *   npm run eval:answers -- --questions <file.json> --docs <folder> [--judge-model <id>]
 *
 * In memory only; nothing is written to the database. Uses the app's AI
 * settings (.env.local): Vertex AI `eu`, or locally GEMINI_API_KEY with
 * made-up documents only. Refuses AI_FAKE=1. Exits 1 when the pass mark isn't met.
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
  const { OWN_ANSWER_SET, SAMPLE_ANSWER_SET, runAnswerEval } = await import("../src/lib/eval/answers");
  const { EvalSetError } = await import("../src/lib/eval/run");
  const { formatAnswerReport, summarize } = await import("../src/lib/eval/rubrics");

  const env = getServerEnv();
  if (env.AI_MODE === "fake") {
    console.error("AI_FAKE=1 is set: fake answers would make these scores meaningless. Unset it in .env.local and try again.");
    process.exit(1);
  }
  const set = process.argv.includes("--sample")
    ? SAMPLE_ANSWER_SET
    : { questionsPath: arg("--questions") ?? OWN_ANSWER_SET.questionsPath, docsDir: arg("--docs") ?? OWN_ANSWER_SET.docsDir };
  if (!existsSync(set.questionsPath) || !existsSync(set.docsDir)) {
    console.error(
      `Missing ${set.questionsPath} or ${set.docsDir}.\n` +
        "Write eval/answers.json (see eval/README.md) next to your made-up documents in eval/documents/,\n" +
        "or try the sample set: npm run eval:answers -- --sample",
    );
    process.exit(1);
  }
  const judgeModel = arg("--judge-model") ?? env.GEMINI_ANSWER_MODEL;
  console.log(`AI mode: ${env.AI_MODE}${env.AI_MODE === "gemini-api-key" ? " (made-up documents only)" : ` (location ${env.GOOGLE_CLOUD_LOCATION})`}`);
  console.log(`Set: ${set.questionsPath} + ${set.docsDir}/  ·  threshold ${MATCH_THRESHOLD}, top ${TOP_K}`);
  console.log(`Answer model: ${env.GEMINI_ANSWER_MODEL}  ·  judge model: ${judgeModel}\n`);
  try {
    const results = await runAnswerEval(set, { judgeModel, onProgress: (step) => console.log(`  ${step}…`) });
    const report = summarize(results);
    console.log(`\n${formatAnswerReport(results, report)}`);
    process.exit(report.pass ? 0 : 1);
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
