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

export const qwenSpeeds = [0.75, 0.8, 0.85, 0.9, 0.95, 1] as const;
export const defaultQwenSpeed = 0.85;

// Profile presets may include a tempo. Only the bare voice ID goes to DashScope.
export function qwenPreset(id?: string) {
  const [voice, rate] = (id ?? '').split('@');
  return {
    voice: qwenVoice(voice),
    speed: qwenSpeeds.find((speed) => String(speed) === rate) ?? defaultQwenSpeed,
  };
}

export function qwenPresetId(
  voice: (typeof qwenVoices)[number],
  speed: (typeof qwenSpeeds)[number]
) {
  return speed === defaultQwenSpeed ? voice : `${voice}@${speed}`;
}

export function qwenVoice(preference?: string | null) {
  return qwenVoices.find((voice) => voice === preference) ?? qwenVoices[0];
}
