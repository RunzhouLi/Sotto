// Qwen3-TTS-Flash system voices with German support. The first is the profile default.
export const qwenVoices = [
  'Lenn',
  'Serena',
  'Neil',
  'Elias',
  'Kai',
  'Jennifer',
  'Ryan',
  'Cherry',
] as const;
export const qwenSpeaker = 'qwen:HOST';

export function qwenVoice(preference?: string | null) {
  return qwenVoices.find((voice) => voice === preference) ?? qwenVoices[0];
}
