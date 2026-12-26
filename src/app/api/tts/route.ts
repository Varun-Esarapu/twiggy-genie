import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth";

export async function POST(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return NextResponse.json({ error: "GROQ_API_KEY missing" }, { status: 500 });
    }

    const { text } = (await req.json().catch(() => ({}))) as { text?: string };
    const clean = (text ?? "")
      .replace(/\|[-:\s|]+\|/g, " ")
      .replace(/\|/g, " ")
      .replace(/[*_`#]+/g, "")
      .replace(/₹\s*(\d+)/g, "$1 rupees")
      .replace(/\b(\d+)\s*min\b/gi, "$1 minutes")
      .replace(/[\u{1F300}-\u{1FAFF}]/gu, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 200);

    if (!clean) {
      return NextResponse.json({ error: "Empty text" }, { status: 400 });
    }

    const groqRes = await fetch("https://api.groq.com/openai/v1/audio/speech", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "canopylabs/orpheus-v1-english",
        input: clean,
        voice: "autumn",
        response_format: "wav",
      }),
    });

    if (!groqRes.ok) {
      const errText = await groqRes.text().catch(() => "");
      console.error("Groq TTS error:", groqRes.status, errText);
      return NextResponse.json(
        { error: "TTS unavailable", status: groqRes.status },
        { status: groqRes.status }
      );
    }

    const audioBuffer = await groqRes.arrayBuffer();
    return new NextResponse(audioBuffer, {
      status: 200,
      headers: {
        "Content-Type": "audio/wav",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    console.error("POST /api/tts failed:", err);
    return NextResponse.json({ error: "TTS failed" }, { status: 500 });
  }
}
