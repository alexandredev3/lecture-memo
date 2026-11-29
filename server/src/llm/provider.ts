import type { z } from "zod";

export const PROVIDER_IDS = ["claude-code"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export type LlmRequest = {
  system: string;
  prompt: string;
  schema: z.ZodType;
  model: string;
  effort: Effort;
  signal: AbortSignal;
};

export interface LlmProvider {
  readonly label: string;
  readonly defaultModel: string;
  generate(request: LlmRequest): Promise<unknown>;
  setupWarning?(): string | undefined;
}
