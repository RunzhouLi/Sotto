import { z } from 'zod';
import type { ProviderTransport } from 'thesidedoor-core/providers/transport';
import { detectAudioFormat } from '../../audio-format';
import { convertInlineAudioTags } from '../../tts-expression-mapper';
import type { VoiceMatchMetadata } from '../../voice-pool';
import type { SttProvider, SttTranscriptionOptions } from '../stt';
import type { SpeechParams, TtsProvider } from '../tts';
import { GEMINI_VOICE_POOL, selectVoicePairFromPool } from '../tts-voices';

const offset = z
  .string()
  .regex(/^\d+(?:\.\d+)?s$/)
  .transform(parseFloat);
const partSchema = z.object({
  text: z.string().optional(),
  audioTranscription: z
    .object({
      text: z.string().optional(),
      words: z
        .array(
          z.object({
            word: z.string(),
            startOffset: offset.optional(),
            endOffset: offset,
          })
        )
        .optional(),
    })
    .optional(),
  inlineData: z.object({ mimeType: z.string(), data: z.string().min(1) }).optional(),
});
const responseSchema = z.object({
  candidates: z
    .array(
      z.object({
        finishReason: z.literal('STOP'),
        content: z.object({ parts: z.array(partSchema).optional() }).optional(),
      })
    )
    .min(1),
});

export function geminiEndpoint(model: string) {
  if (!/^[\w.-]+$/.test(model)) throw new Error('Invalid Gemini speech model');
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

class GeminiSpeech {
  constructor(
    private readonly apiKey: string,
    private readonly transport: ProviderTransport,
    protected readonly model: string
  ) {
    if (!apiKey.trim()) throw new Error('No Google Gemini speech credential is saved');
  }

  protected async generate(
    part: object,
    generationConfig: object,
    options: SttTranscriptionOptions
  ) {
    const timeout = AbortSignal.timeout(105_000);
    const response = await this.transport.authenticatedFetch(
      geminiEndpoint(this.model),
      {
        method: 'POST',
        headers: { 'x-goog-api-key': this.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [part] }], generationConfig }),
        signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
      },
      {
        onDispatch: options.onDispatch ?? (() => {}),
        onConsumed: ({ status }) => {
          if (status < 500) options.onSettled?.();
        },
      }
    );
    if (!response.ok) {
      await response.text();
      throw new Error(`Gemini speech request failed (${response.status})`);
    }
    const result = responseSchema.safeParse(await response.json());
    if (!result.success) throw new Error('Incomplete Gemini speech response');
    return result.data.candidates[0].content?.parts?.[0];
  }
}

export class GeminiTtsProvider extends GeminiSpeech implements TtsProvider {
  readonly providerId = 'google';

  getModelId() {
    return this.model;
  }

  getVoiceId(speaker: string, episodeId = 'default', metadata?: VoiceMatchMetadata) {
    const pair = selectVoicePairFromPool(GEMINI_VOICE_POOL, episodeId, metadata);
    return speaker === 'HOST' || speaker === 'GUEST' ? pair.host.id : pair.expert.id;
  }

  async generateSpeech(params: SpeechParams) {
    const part = await this.generate(
      { text: convertInlineAudioTags(params.text, this.providerId) },
      {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: params.voiceId } } },
      },
      params
    );
    if (part?.inlineData?.mimeType !== 'audio/wav') throw new Error('Expected Gemini WAV audio');
    const audio = Buffer.from(part.inlineData.data, 'base64');
    if (detectAudioFormat(audio).ext !== 'wav') throw new Error('Invalid Gemini WAV audio');
    return audio;
  }
}

export class GeminiSttProvider extends GeminiSpeech implements SttProvider {
  async transcribe(audio: Buffer, options: SttTranscriptionOptions = {}) {
    const wav = detectAudioFormat(audio).ext === 'wav';
    const bytes = wav ? audio : await encodeFlac(audio, options.signal);
    if (!bytes.length || bytes.length > 18 * 1024 * 1024)
      throw new Error('Invalid Gemini recording size');
    const part = await this.generate(
      {
        inlineData: { mimeType: wav ? 'audio/wav' : 'audio/flac', data: bytes.toString('base64') },
      },
      {
        audioTranscriptionConfig: {
          languageCodes: options.language ? [options.language] : [],
          wordTimestamp: true,
        },
      },
      options
    );
    // Silent recordings complete with STOP and no content.
    const text = part?.audioTranscription?.text ?? part?.text ?? '';
    const words = (part?.audioTranscription?.words ?? []).map((item) => ({
      word: item.word,
      start: item.startOffset ?? 0,
      end: item.endOffset,
    }));
    const segments = words.length
      ? [{ start: words[0].start, end: words[words.length - 1].end, text }]
      : [];
    return { text, words, segments, language: options.language };
  }
}

async function encodeFlac(audio: Buffer, signal?: AbortSignal) {
  const { ProcessRunner } = await import('thesidedoor-core/runtime/process');
  const chunks: Uint8Array[] = [];
  const output = new ProcessRunner(1).streamBytes({
    command: 'ffmpeg',
    args: [
      '-v',
      'error',
      '-protocol_whitelist',
      'pipe',
      '-i',
      'pipe:0',
      '-vn',
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      'flac',
      'pipe:1',
    ],
    environment: { PATH: process.env.PATH },
    input: audio,
    signal,
    timeoutMs: 30_000,
    maxOutputBytes: 18 * 1024 * 1024,
  });
  for await (const chunk of output) {
    if (chunk.channel === 'stdout') chunks.push(chunk.bytes);
  }
  return Buffer.concat(chunks);
}
