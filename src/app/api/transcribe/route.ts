import { NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/auth";

const MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Speech-to-Text endpoint using Groq Whisper (whisper-large-v3-turbo).
 * Works reliably across Brave, Chrome, Edge, and mobile without relying on
 * browser-specific Google Speech endpoints.
 */
export async function POST(req: Request) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: "GROQ_API_KEY is not configured." },
        { status: 500 }
      );
    }

    const formData = await req.formData();
    const audio = formData.get("file");

    if (!(audio instanceof Blob)) {
      return NextResponse.json(
        { error: "No audio file provided." },
        { status: 400 }
      );
    }

    if (audio.size > MAX_AUDIO_BYTES) {
      return NextResponse.json(
        { error: "Audio file too large (max 5 MB)." },
        { status: 413 }
      );
    }

    const mime = (audio.type || "").toLowerCase();
    if (mime && !mime.startsWith("audio/") && !mime.startsWith("video/webm")) {
      return NextResponse.json(
        { error: "Invalid audio format." },
        { status: 400 }
      );
    }

    const groqForm = new FormData();
    groqForm.append("file", audio, "recording.webm");
    groqForm.append("model", "whisper-large-v3-turbo");
    groqForm.append("language", "en");

    const res = await fetch(
      "https://api.groq.com/openai/v1/audio/transcriptions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        body: groqForm,
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Transcription error: ${errText}` },
        { status: res.status }
      );
    }

    const data = (await res.json()) as { text?: string };
    return NextResponse.json({ text: data.text?.trim() ?? "" });
  } catch (err) {
    console.error("POST /api/transcribe failed:", err);
    return NextResponse.json(
      { error: "Transcription failed." },
      { status: 500 }
    );
  }
}
