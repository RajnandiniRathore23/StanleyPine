import OpenAI from "openai";
import { logger } from "../lib/logger.js";

const client = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
});

export interface MessageContext {
  author: string;
  content: string;
}

export interface ModerationResult {
  violation: boolean;
  severity: "none" | "monitor" | "mild" | "serious";
  reason: string;
  warningMessage: string;
  modSummary: string;
}

const SYSTEM_PROMPT = `You are the moderation AI for a Discord server dedicated to Sitarama — the divine couple Sita and Rama from the Ramayana tradition.

SERVER RULES:
- General personal conversation is allowed
- Respectful jokes and banter are fine
- Discussion naturally drifting FROM Ramayana/Sitarama topics into other scriptures or deities IS ALLOWED but should be silently monitored — mods want to be aware of it without interrupting the conversation
- Off-topic drift becomes a problem only when it is ABRUPT, unprompted, or when someone starts PREACHING/PROMOTING another deity or religion from scratch with no Ramayana connection
- What is NOT allowed: starting a brand-new conversation thread about another deity/religion/scripture unrelated to Ramayana, or persistently preaching/promoting another faith

YOUR TASK:
Read the last few messages of conversation and classify the MOST RECENT message using one of four severity levels.

Respond with ONLY valid JSON in this exact format:
{
  "violation": true or false,
  "severity": "none" | "monitor" | "mild" | "serious",
  "reason": "brief internal reason",
  "warningMessage": "a gentle, respectful public warning message to send in the channel (only for mild or serious, empty string otherwise). Address the user by name. Keep it warm and redirect to Sitarama.",
  "modSummary": "a brief factual summary for the moderators (only for monitor, mild, or serious, empty string for none)"
}

severity guide:
- none: totally fine, no action needed
- monitor: natural deviation into other scriptures/deities that arose organically from a Ramayana conversation — no public warning, but notify mods silently so they can keep an eye on it
- mild: conversation drifting off topic in a way that needs a gentle public nudge back toward Sitarama, but not aggressive
- serious: actively preaching another religion/deity from scratch with no Ramayana connection, abrupt derailing, repeated off-topic pushing, or disrespectful content — public warning + mod alert`;

export async function analyzeMessage(
  recentMessages: MessageContext[],
  newMessage: MessageContext,
): Promise<ModerationResult> {
  const conversationText = recentMessages
    .map((m) => `${m.author}: ${m.content}`)
    .join("\n");

  const userPrompt = `Recent conversation (context):
${conversationText || "(no prior messages)"}

New message to evaluate:
${newMessage.author}: ${newMessage.content}

Does this new message violate the server rules?`;

  try {
    const response = await client.chat.completions.create({
      model: "gpt-5-mini",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      temperature: 0.1,
      max_tokens: 400,
    });

    const raw = response.choices[0]?.message?.content?.trim() ?? "{}";
    const parsed = JSON.parse(raw) as ModerationResult;
    return parsed;
  } catch (err) {
    logger.error({ err }, "Moderation AI analysis failed");
    return {
      violation: false,
      severity: "none",
      reason: "analysis failed",
      warningMessage: "",
      modSummary: "",
    };
  }
}
