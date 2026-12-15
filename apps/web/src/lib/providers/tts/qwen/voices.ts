export const qwenModel = 'qwen3-tts-flash';
export const nativeQwenModel = 'qwen-audio-3.1-tts-flash';
export const nativeQwenVoices = [
  'xunanchuan_v3.1',
  'longanhuan_v3.1',
  'longanlingxin_v3.1',
  'longanfengyue_v3.1',
] as const;
export const nativeQwenNames: Record<(typeof nativeQwenVoices)[number], string> = {
  'xunanchuan_v3.1': 'Xu Nanchuan',
  'longanhuan_v3.1': 'Long Anhuan',
  'longanlingxin_v3.1': 'Long Anlingxin',
  'longanfengyue_v3.1': 'Long Anfengyue',
};
export const classicQwenVoices = [
  'Lenn',
  'Serena',
  'Neil',
  'Elias',
  'Kai',
  'Jennifer',
  'Ryan',
  'Cherry',
] as const;
export const qwenVoices = [...nativeQwenVoices, ...classicQwenVoices] as const;
export const qwenSpeaker = 'qwen:HOST';

export function qwenVoiceModel(id: string) {
  return nativeQwenVoices.some((voice) => voice === id) ? nativeQwenModel : qwenModel;
}

export function qwenVoiceForModel(id: string, model: string) {
  if (qwenVoiceModel(id) === model) return id;
  // A queued episode can still be pinned to the previously selected model.
  return model === nativeQwenModel ? nativeQwenVoices[0] : classicQwenVoices[0];
}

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
  return qwenVoices.find((voice) => voice === preference) ?? classicQwenVoices[0];
}
