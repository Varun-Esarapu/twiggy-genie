/**
 * Natural AI Voice TTS helper:
 * 1) Calls /api/tts (Groq Orpheus canopylabs/orpheus-v1-english) reusing GROQ_API_KEY.
 * 2) Falls back gracefully to browser-native speechSynthesis if /api/tts fails or hits rate limits.
 */
let activeAudio: HTMLAudioElement | null = null;
let cachedVoice: SpeechSynthesisVoice | null = null;

function pickBestVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const preferred = [
    (v: SpeechSynthesisVoice) => /natural|neural/i.test(v.name) && /en-IN/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /natural|neural/i.test(v.name) && /^en/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /google/i.test(v.name) && /en-IN/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /en-IN/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /google/i.test(v.name) && /^en/i.test(v.lang),
    (v: SpeechSynthesisVoice) => /^en/i.test(v.lang),
  ];
  for (const matcher of preferred) {
    const match = voices.find(matcher);
    if (match) return match;
  }
  return voices[0] ?? null;
}

function browserFallbackSpeak(text: string): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  const clean = text
    .replace(/\|[-:\s|]+\|/g, " ")
    .replace(/\|/g, " ")
    .replace(/[*_`#]+/g, "")
    .replace(/₹\s*(\d+)/g, "$1 rupees")
    .replace(/\b(\d+)\s*min\b/gi, "$1 minutes")
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return;

  const speak = () => {
    const utterance = new SpeechSynthesisUtterance(clean);
    if (!cachedVoice) {
      const voices = window.speechSynthesis.getVoices();
      if (voices.length > 0) cachedVoice = pickBestVoice(voices);
    }
    if (cachedVoice) utterance.voice = cachedVoice;
    utterance.rate = 0.98;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  };

  if (window.speechSynthesis.getVoices().length === 0) {
    window.speechSynthesis.onvoiceschanged = () => {
      window.speechSynthesis.onvoiceschanged = null;
      speak();
    };
  } else {
    speak();
  }
}

export function stopSpeaking(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio = null;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakText(text: string): Promise<void> {
  if (typeof window === "undefined") return;
  stopSpeaking();
  try {
    const res = await fetch("/api/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      browserFallbackSpeak(text);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    activeAudio = audio;
    audio.onended = () => {
      URL.revokeObjectURL(url);
      if (activeAudio === audio) activeAudio = null;
    };
    await audio.play();
  } catch {
    browserFallbackSpeak(text);
  }
}
