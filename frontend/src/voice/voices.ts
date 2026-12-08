/**
 * Per-speaker voices. Real mode: the server's TTS voice ids (gpt-audio voices: marin, onyx, echo…).
 * Browser fallback (mock / low-data): a speechSynthesis voice + pitch/rate per voice id, so the
 * customer agent and each shop agent still sound different (PLAN §6).
 */
export type VoiceProfile = { pitch: number; rate: number; prefer: RegExp[]; gender: "f" | "m" };

const PROFILES: Record<string, VoiceProfile> = {
  // your agent: calm, clear
  marin: { pitch: 1.05, rate: 1.03, gender: "f", prefer: [/samantha/i, /google us english/i, /aria|jenny|zira/i, /female/i] },
  // Tendai (Harare Tailoring): deep, unhurried
  onyx: { pitch: 0.78, rate: 0.96, gender: "m", prefer: [/daniel/i, /google uk english male/i, /guy|davis|david/i, /\bmale/i] },
  // Rufaro (Sable & Steel): bright, quick
  echo: { pitch: 1.12, rate: 1.08, gender: "m", prefer: [/alex|fred/i, /google uk english male/i, /ryan|mark/i, /\bmale/i] },
  alloy: { pitch: 1, rate: 1, gender: "f", prefer: [/google us english/i] },
  shimmer: { pitch: 1.2, rate: 1.05, gender: "f", prefer: [/karen|moira|tessa/i, /female/i] },
  fable: { pitch: 0.95, rate: 1, gender: "m", prefer: [/arthur|oliver/i, /\bmale/i] },
  sage: { pitch: 1, rate: 1, gender: "f", prefer: [/victoria|serena/i, /female/i] },
};

export function voiceProfile(voiceId: string | undefined): VoiceProfile {
  if (voiceId && PROFILES[voiceId]) return PROFILES[voiceId];
  // Stable pseudo-random profile for unknown ids.
  let h = 0;
  for (const ch of voiceId ?? "x") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return { pitch: 0.85 + (h % 40) / 100, rate: 0.95 + (h % 15) / 100, gender: h % 2 ? "m" : "f", prefer: [] };
}

/** Pick an installed English voice for a profile (falls back to the default voice). */
export function pickVoice(profile: VoiceProfile, voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const en = voices.filter((v) => /^en[-_]/i.test(v.lang));
  for (const re of profile.prefer) {
    const v = en.find((x) => re.test(x.name));
    if (v) return v;
  }
  return en.find((v) => v.default) ?? en[0];
}
