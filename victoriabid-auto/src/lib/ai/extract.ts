import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { ExtractedRfp } from "../types";
import { EXTRACTION_SYSTEM, extractionUserPrompt } from "./prompts";

export function aiEnabled(): boolean {
  return process.env.AI_EXTRACTION === "1" && !!process.env.ANTHROPIC_API_KEY;
}

const MODEL = process.env.AI_MODEL ?? "claude-opus-5-5";
/** Long RFPs are cut at this many characters; the scope and instructions are near the front. */
const MAX_CHARS = 120_000;

/**
 * Reads RFP text with Claude into the ExtractedRfp schema. Returns null on any
 * failure (no key, refusal, network, schema mismatch) so the caller falls
 * back to the rule-based reader; ingestion never stops because of AI.
 */
export async function aiExtract(args: { title: string; buyer: string; text: string }): Promise<ExtractedRfp | null> {
  if (!aiEnabled()) return null;
  try {
    const client = new Anthropic();
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      output_config: { effort: "low", format: zodOutputFormat(ExtractedRfp) },
      system: EXTRACTION_SYSTEM,
      messages: [{ role: "user", content: extractionUserPrompt({ ...args, text: args.text.slice(0, MAX_CHARS) }) }],
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return null;
    const parsed = ExtractedRfp.safeParse({ ...response.parsed_output, extractor: "ai" });
    return parsed.success ? parsed.data : null;
  } catch (error) {
    if (error instanceof Anthropic.APIError) console.warn(`AI extraction failed (${error.status}); using the rule-based reader.`);
    else console.warn("AI extraction failed; using the rule-based reader.", error);
    return null;
  }
}
