import type { z } from "zod";
import { config } from "../config.ts";
import { claudeCode } from "./claude-code.ts";
import type { LlmProvider, LlmRequest, ProviderId } from "./provider.ts";

const PROVIDERS: Record<ProviderId, LlmProvider> = {
  "claude-code": claudeCode,
};

const TIMEOUT_MINUTES = 10;

export const llm = PROVIDERS[config.llm.provider];

export async function generateJson<T>(
  request: Omit<LlmRequest, "schema" | "signal"> & { schema: z.ZodType<T> },
): Promise<T> {
  const signal = AbortSignal.timeout(TIMEOUT_MINUTES * 60_000);
  let output: unknown;
  try {
    output = await llm.generate({ ...request, signal });
  } catch (error) {
    if (signal.aborted) throw new Error(`${llm.label} took longer than ${TIMEOUT_MINUTES} minutes`, { cause: error });
    throw error;
  }
  const parsed = request.schema.safeParse(output);
  if (!parsed.success) {
    throw new Error(`${llm.label} returned an answer in an unexpected shape: ${parsed.error.message}`);
  }
  return parsed.data;
}
