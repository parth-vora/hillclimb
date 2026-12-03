import {
  streamText,
  convertToModelMessages,
  createUIMessageStreamResponse,
  toUIMessageStream,
} from "ai";
import history from "../../../public/data/history.json";

export const maxDuration = 30; // seconds this function may run

// The run's results, as text the model can read (capped so it stays cheap)
const DATA = JSON.stringify(history).slice(0, 60000);

const SYSTEM = `You are the analyst for an AI agent experiment.
A cheap model (Claude Haiku) does customer support on the tau-bench telecom domain.
An optimizer (Claude Opus) read its failures and proposed one change per iteration,
kept only if the dev score improved. A hidden holdout set checks the gains are real.

Rules:
- Answer ONLY from the data below. If it doesn't say, say so.
- Be concise: under 120 words, plain language.
- Cite numbers: iteration, scores, costs.

DATA:
${DATA}`;

export async function POST(req) {
  const { messages } = await req.json();
  const result = streamText({
    model: "anthropic/claude-haiku-5.5",
    system: SYSTEM,
    messages: await convertToModelMessages(messages.slice(-10)), // last 10 only
    maxOutputTokens: 400,
  });
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}