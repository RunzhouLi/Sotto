import { setTimeout } from 'node:timers/promises';
import { z } from 'zod';
import type { MediaTransport, ProviderTransport } from 'thesidedoor-core/providers/transport';
import { detectAudioFormat } from '@/lib/audio-format';
import { checkRateLimit } from '@/lib/redis';
import { stripInlineAudioTags } from '@/lib/tts-expression-mapper';
import { TtsParentStoppedError } from '../../capacity/tts';
import type { SpeechParams, TtsProvider } from '../../tts';
import { getProviderMeta } from '../../tts-registry';
import { QWEN_VOICE_POOL, selectVoiceSetFromPool } from '../../tts-voices';
import type { qwenConnection } from './config';
import { nativeQwenModel, qwenVoiceForModel, qwenVoiceModel, type qwenPreset } from './voices';
import { adjustWavTempo } from '@/lib/audio/tts-media';

const languages: Record<string, string> = {
  de: 'German',
  en: 'English',
  zh: 'Chinese',
  ja: 'Japanese',
  ko: 'Korean',
  fr: 'French',
  es: 'Spanish',
  it: 'Italian',
  pt: 'Portuguese',
  ru: 'Russian',
};
const responseSchema = z.object({
  output: z.object({ finish_reason: z.literal('stop'), audio: z.object({ url: z.url() }) }),
});

export class QwenTtsProvider implements TtsProvider {
  readonly providerId = 'qwen';

  constructor(
    private readonly connection: ReturnType<typeof qwenConnection>,
    private readonly transport: ProviderTransport,
    private readonly media: MediaTransport,
    private readonly preset: ReturnType<typeof qwenPreset>
  ) {}

  get renderSpeed() {
    return this.preset.speed;
  }

  getModelId() {
    return this.connection.model;
  }

  getVoiceId(speaker: string, episodeId = 'default') {
    const primary = qwenVoiceForModel(this.preset.voice, this.getModelId());
    if (speaker === 'HOST' || speaker === 'GUEST') return primary;
    return selectVoiceSetFromPool(
      QWEN_VOICE_POOL.filter((v) => v.id !== primary && qwenVoiceModel(v.id) === this.getModelId()),
      episodeId,
      1
    )[0].id;
  }

  async generateSpeech(params: SpeechParams) {
    if (
      !QWEN_VOICE_POOL.some((voice) => voice.id === params.voiceId) ||
      qwenVoiceModel(params.voiceId) !== this.getModelId()
    )
      throw new Error('Unknown Qwen voice');
    const text = stripInlineAudioTags(params.text);
    if (!text.trim() || Array.from(text).length > getProviderMeta(this.providerId).maxSegmentChars)
      throw new Error('Invalid Qwen speech text length');
    const timeout = AbortSignal.timeout(105_000);
    const signal = params.signal ? AbortSignal.any([params.signal, timeout]) : timeout;
    const native = this.getModelId() === nativeQwenModel;
    const language = params.language?.toLowerCase().split('-')[0];
    const body = JSON.stringify({
      model: this.getModelId(),
      input: {
        text,
        voice: params.voiceId,
        ...(native
          ? {
              format: 'wav',
              sample_rate: 24000,
              rate: this.renderSpeed,
              ...(language && !['zh', 'en'].includes(language)
                ? { language_hints: [language] }
                : {}),
            }
          : { language_type: languages[language ?? ''] ?? 'Auto' }),
      },
    });
    let retries = 0;
    for (;;) {
      signal.throwIfAborted();
      if (await params.shouldStop?.()) throw new TtsParentStoppedError();
      const slot = await checkRateLimit(`qwen-tts:${this.getModelId()}`, 180, 60);
      if (!slot.allowed) {
        await setTimeout(Math.max(1, slot.resetAt - Date.now()), undefined, { signal });
        continue;
      }
      const response = await this.transport.authenticatedFetch(
        this.connection.endpoint,
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${this.connection.apiKey}`,
            'content-type': 'application/json',
          },
          body,
          signal,
        },
        {
          onDispatch: params.onDispatch ?? (() => {}),
          onConsumed: ({ status }) => {
            if (status < 500) params.onSettled?.();
          },
        }
      );
      if (response.ok) {
        const result = responseSchema.safeParse(await response.json());
        if (!result.success) throw new Error('Incomplete Qwen speech response');
        const url = new URL(result.data.output.audio.url);
        // DashScope returns a signed HTTP URL. The same signature works over HTTPS.
        if (url.protocol === 'http:') url.protocol = 'https:';
        const audio = Buffer.from(await this.media.downloadMedia(url.href, { signal }));
        if (detectAudioFormat(audio).ext !== 'wav') throw new Error('Invalid Qwen WAV audio');
        return native ? audio : adjustWavTempo(audio, this.renderSpeed, { signal });
      }
      await response.text();
      if (response.status !== 429 || retries >= 3)
        throw new Error(`Qwen speech request failed (${response.status})`);
      const header = response.headers.get('retry-after')?.trim() ?? '';
      const retryAfter = /^\d+$/.test(header)
        ? Number(header) * 1000
        : Date.parse(header) - Date.now();
      const delay = Math.max(1000 * 2 ** retries++, Number.isFinite(retryAfter) ? retryAfter : 0);
      if (delay >= 105_000) throw new Error('Qwen retry exceeds request deadline (429)');
      await setTimeout(delay, undefined, { signal });
    }
  }
}
