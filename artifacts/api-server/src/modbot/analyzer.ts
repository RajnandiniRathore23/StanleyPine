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
  severity: "none" | "mild" | "serious";
  reason: string;
  warningMessage: string;
  modSummary: string;
}

const SYSTEM_PROMPT = `You are the moderation AI for a Discord server dedicated to Sitarama — the divine couple Sita and Rama from the Ramayana tradition.

SERVER RULES:
- General personal conversation is allowed
- Respectful jokes and banter are fine
- Discussion naturally drifting FROM Ramayana/Sitarama topics to related spiritual themes is acceptable
- Off-topic drift is only a problem when it is ABRUPT or when someone starts PREACHING or PROMOTING another deity/religion/book from scratch (not as a natural continuation of the conversation)
- Mild references to other deities that arise naturally from Ramayana discussion are fine (e.g. "like how Shiva blessed Rama..." is fine)
- What is NOT allowed: starting a new conversation thread about another deity/religion/scripture unrelated to Ramayana, or preaching/promoting another faith/deity persistently

YOUR TASK:
Read the last few messages of conversation and decide if the MOST RECENT message violates the rules.

Respond with ONLY valid JSON in this exact format:
{
  "violation": true or false,
  "severity": "none" | "mild" | "serious",
  "reason": "brief internal reason",
  "warningMessage": "a gentle, respectful public warning message to send in the channel (only if violation is true, otherwise empty string). Address the user by name. Keep it warm and redirect to Sitarama.",
  "modSummary": "a brief factual summary for the moderators explaining what happened and why it was flagged (only if violation is true, otherwise empty string)"
}

severity guide:
- none: no violation
- mild: drifting off topic but not aggressively, first gentle nudge needed
- serious: actively preaching another religion/deity from scratch, repeated off-topic push, or disrespectful content`;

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
