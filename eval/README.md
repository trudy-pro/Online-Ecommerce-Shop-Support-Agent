# Threshold evaluation

`MATCH_THRESHOLD` (in `src/config/assistant.ts`) decides how similar a
document chunk must be to a question before the chat uses it. Too high and
answerable questions get "Not in the knowledge base"; too low and unrelated
questions get an answer anyway. `npm run eval:threshold` measures both, for
thresholds from 0.30 to 0.90 in steps of 0.025.

## Your own set (not committed)
1. Put the documents in `eval/documents/` (.pdf, .txt, .docx or .pptx).
2. Write `eval/questions.json`: about 20 questions like staff would ask, each
   with the file that answers it, or `null` if the right reply is "Not in the
   knowledge base". Include several `null` questions.

   ```json
   [
     { "question": "How long does delivery to Germany take?", "expected_file": "delivery.txt" },
     { "question": "Do you sell gift wrapping?", "expected_file": null }
   ]
   ```
3. Run `npm run eval:threshold`.

Both are git-ignored, because this repository is public. **Use made-up
documents and questions only** (shop-style, not real policies or customer
cases). With `GEMINI_API_KEY` set locally, that's required anyway.

## Sample set (committed)
`eval/sample-questions.json` asks 20 made-up questions about the four
documents in `docs/sample-documents/`. Try it with
`npm run eval:threshold -- --sample`.

## Reading the output
- **Per question:** the best similarity of the expected file and of any other
  file. A good threshold sits below the first number and above the second.
- **Hit rate:** answerable questions whose expected file is among the top 5
  matches above the threshold.
- **Fallback:** "not in the knowledge base" questions with no match at all.
- **Overall:** share of all questions handled right. The suggested value is a
  starting point; we pick the final one together.

Nothing is written to the database. The documents and questions are sent to
the embedding model only (the same one the app uses).

## Guard
`npm run test:live` re-runs the evaluation at the current `MATCH_THRESHOLD`
(your set if present, otherwise the sample set) and fails if hit rate or
fallback accuracy drop below the agreed floors in
`src/lib/eval/threshold.live.test.ts`.
