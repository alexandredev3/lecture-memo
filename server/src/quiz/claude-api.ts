import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { config } from "../config.ts";
import { QuizSchema, type QuizContent } from "./schema.ts";

let client: Anthropic | null = null;

/** Calls the Claude API directly. Credentials: ANTHROPIC_API_KEY or an `ant auth login` profile. */
export async function generateWithApi(system: string, user: string): Promise<QuizContent> {
  client ??= new Anthropic();

  let response;
  try {
    response = await client.beta.messages.parse({
      model: config.quiz.model,
      // Thinking counts toward this too. Above ~21K the SDK refuses to send without streaming.
      max_tokens: 20000,
      // If the model declines for a policy reason, the API retries on its recommended fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: config.quiz.effort,
        format: betaZodOutputFormat(QuizSchema),
      },
      system,
      messages: [{ role: "user", content: user }],
    });
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new Error("The Claude API rejected the credentials. Set ANTHROPIC_API_KEY or run `ant auth login`.", {
        cause: error,
      });
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new Error("Claude API rate limit reached. Try again in a minute.", { cause: error });
    }
    if (error instanceof Anthropic.APIError) {
      throw new Error(`Claude API error ${error.status}: ${error.message}`, { cause: error });
    }
    throw error;
  }

  if (response.stop_reason === "refusal") {
    throw new Error(
      `Claude declined to write questions for this transcript (${response.stop_details?.category ?? "no category"}).`,
    );
  }
  if (response.stop_reason === "max_tokens") {
    throw new Error("Claude ran out of output tokens before finishing the questions.");
  }
  if (!response.parsed_output) {
    throw new Error("Claude's answer did not match the quiz format.");
  }
  return response.parsed_output;
}
