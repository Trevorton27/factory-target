// apps/web/app/api/tutor/route.ts
import { NextRequest, NextResponse } from "next/server";
import { getAnthropic, MODELS } from "@/lib/ai";
import { getSessionUserId } from "@/lib/session";
import { MASTER_PROMPT, TUTOR_SCHEMA, toTutorResponse, type ModelTutorReply } from "./schema";


export async function POST(req: NextRequest) {
  const userId = await getSessionUserId(req);
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const { userText, context } = await req.json();

    if (!userText || !context) {
      return NextResponse.json(
        { error: "Missing userText or context" },
        { status: 400 }
      );
    }

    // Build the prompt with context
    const contextStr = JSON.stringify(context, null, 2);
    const userMessage = `Context:\n${contextStr}\n\nStudent message: ${userText}`;

    // Call Claude
    const anthropic = await getAnthropic();
    const message = await anthropic.messages.create({
      model: MODELS.fast,
      max_tokens: 4096,
      output_config: { effort: "low", format: { type: "json_schema", schema: TUTOR_SCHEMA } },
      system: MASTER_PROMPT,
      messages: [
        {
          role: "user",
          content: userMessage
        }
      ]
    });

    console.log("Claude raw response:", message);

    // Thinking blocks can come first; the reply is the text blocks, constrained by TUTOR_SCHEMA.
    const text = message.content.map((block) => (block.type === "text" ? block.text : "")).join("");

    let responseJson;
    try {
      responseJson = toTutorResponse(JSON.parse(text) as ModelTutorReply);
    } catch {
      console.warn(`tutor: unparseable reply (stop_reason ${message.stop_reason}): ${text.slice(0, 200)}`);
      responseJson = {
        ui_messages: [
          {
            type: "assistant",
            text: "I had trouble formatting my response. Let me help you differently - what specific part are you working on?"
          }
        ]
      };
    }

    return NextResponse.json(responseJson);

  } catch (error) {
    console.error("Tutor API error:", error);
    
    return NextResponse.json(
      {
        ui_messages: [
          {
            type: "system",
            text: "I encountered an error. Please try rephrasing your question."
          }
        ]
      },
      { status: 500 }
    );
  }
}