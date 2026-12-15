// @vitest-environment node
import { createProviderTransport } from 'thesidedoor-core/providers/transport';
import { describe, expect, it, vi } from 'vitest';
import {
  geminiEndpoint,
  GeminiSttProvider,
  GeminiTtsProvider,
} from '@/lib/providers/shared/gemini-speech';
import { getProviderMeta } from '@/lib/providers/tts-registry';
import { getSttProviderMeta, sttUsesTtsCredentials } from '@/lib/providers/stt-registry';
import { captureSottoCredentialDestination } from '@/lib/providers/shared/credential-validation';

const quota = vi.hoisted(() => vi.fn(async () => ({ allowed: true, resetAt: 0 })));
vi.mock('@/lib/redis', () => ({ checkRateLimit: quota }));
const wait = vi.hoisted(() => vi.fn());
vi.mock('node:timers/promises', () => ({ setTimeout: wait }));

const wav = Buffer.from('RIFF0000WAVEdata');
describe('Google Gemini speech', () => {
  it('shares one speech credential on the Google origin', () => {
    expect(sttUsesTtsCredentials('google')).toBe(true);
    const tts = captureSottoCredentialDestination('tts', 'google');
    expect(tts).toMatchObject({
      kind: 'service',
      binding: {
        endpoint: 'https://generativelanguage.googleapis.com',
      },
    });
    expect(captureSottoCredentialDestination('stt', 'google')).toEqual(tts);
    expect(getProviderMeta('google').defaultModel).toBe('gemini-3.8-flash-tts');
    expect(getSttProviderMeta('google').defaultModel).toBe('gemini-transcribe-1');
  });
  it('uses the selected voice and returns decoded WAV bytes', async () => {
    const authenticatedFetch = vi.fn(async (_url: unknown, _options?: RequestInit) =>
      Response.json({
        candidates: [
          {
            finishReason: 'STOP',
            content: {
              parts: [{ inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } }],
            },
          },
        ],
      })
    );
    const provider = new GeminiTtsProvider('test', { authenticatedFetch }, 'custom-tts');
    expect(await provider.generateSpeech({ voiceId: 'Puck', text: 'Hallo' })).toEqual(wav);
    expect(authenticatedFetch.mock.calls[0][0]).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/custom-tts:generateContent'
    );
    expect(JSON.parse(String(authenticatedFetch.mock.calls[0][1]?.body))).toMatchObject({
      generationConfig: {
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
      },
    });
  });
  it('waits for the shared minute window before dispatch and isolates model budgets', async () => {
    wait.mockClear();
    quota.mockClear().mockResolvedValueOnce({ allowed: false, resetAt: Date.now() + 4000 });
    const authenticatedFetch = vi.fn(async () => new Response('denied', { status: 403 }));
    for (const model of ['a', 'b']) {
      const provider = new GeminiTtsProvider('private-value', { authenticatedFetch }, model);
      await expect(provider.generateSpeech({ voiceId: 'Puck', text: 'Hallo' })).rejects.toThrow(
        '(403)'
      );
    }
    expect(wait).toHaveBeenCalledOnce();
    expect(wait.mock.calls[0][0]).toBeGreaterThan(3000);
    expect(authenticatedFetch).toHaveBeenCalledTimes(2);
    expect(quota).toHaveBeenCalledTimes(3);
    expect(quota).toHaveBeenCalledWith(expect.stringMatching(/^gemini-tts:[a-f0-9]{64}$/), 10, 60);
    expect(quota.mock.calls[0]).toEqual(quota.mock.calls[1]);
    expect(quota.mock.calls[2]).not.toEqual(quota.mock.calls[1]);
  });
  it('serializes Google speech and observes each throttled request before retrying', async () => {
    const url = geminiEndpoint('custom-tts');
    const implementation = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('busy', { status: 429, headers: { 'retry-after': '12' } })
      )
      .mockResolvedValueOnce(
        Response.json({ error: { details: [{ retryDelay: '18.5s' }] } }, { status: 429 })
      )
      .mockResolvedValueOnce(new Response('busy', { status: 429 }))
      .mockResolvedValueOnce(
        Response.json({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [{ inlineData: { mimeType: 'audio/wav', data: wav.toString('base64') } }],
              },
            },
          ],
        })
      );
    const admit = vi.fn(async () => {});
    const provider = new GeminiTtsProvider(
      'test',
      createProviderTransport({
        rules: [{ method: 'POST', url }],
        admit,
        implementation,
      }),
      'custom-tts'
    );
    const events: string[] = [];
    wait.mockClear();
    expect(await provider.getConcurrencyLimit()).toBe(1);
    expect(
      await provider.generateSpeech({
        voiceId: 'Puck',
        text: 'Hallo',
        onDispatch: () => events.push('dispatch'),
        onSettled: () => events.push('settled'),
      })
    ).toEqual(wav);
    expect(wait.mock.calls.map((call) => call[0])).toEqual([12000, 18500, 32000]);
    expect(admit).toHaveBeenCalledTimes(4);
    expect(events).toEqual(Array(4).fill(['dispatch', 'settled']).flat());
  });
  it('bounds repeated throttling and suppresses raw provider details', async () => {
    const authenticatedFetch = vi.fn(async () => new Response('private failure', { status: 429 }));
    wait.mockClear();
    const provider = new GeminiTtsProvider('test', { authenticatedFetch }, 'custom-tts');
    await expect(provider.generateSpeech({ voiceId: 'Puck', text: 'Hallo' })).rejects.toThrow(
      /^Gemini speech request failed \(429\)$/
    );
    expect(wait.mock.calls.map((call) => call[0])).toEqual([8000, 16000, 32000]);
    expect(authenticatedFetch).toHaveBeenCalledTimes(4);
  });
  it('stops during backoff and never retries transcription or non-429 failures', async () => {
    const authenticatedFetch = vi
      .fn()
      .mockResolvedValueOnce(new Response('busy', { status: 429 }))
      .mockResolvedValueOnce(new Response('busy', { status: 429 }))
      .mockResolvedValueOnce(new Response('private failure', { status: 403 }));
    const provider = new GeminiTtsProvider('test', { authenticatedFetch }, 'custom-tts');
    const params = { voiceId: 'Puck', text: 'Hallo' };
    await expect(
      provider.generateSpeech({ ...params, shouldStop: async () => true })
    ).rejects.toThrow('Parent execution stopped');
    await expect(
      new GeminiSttProvider('test', { authenticatedFetch }, 'custom-stt').transcribe(wav)
    ).rejects.toThrow('(429)');
    await expect(provider.generateSpeech(params)).rejects.toThrow(
      'Gemini speech request failed (403)'
    );
    expect(authenticatedFetch).toHaveBeenCalledTimes(3);
  });
  it('converts word offsets to seconds and preserves silent STOP', async () => {
    const authenticatedFetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          candidates: [
            {
              finishReason: 'STOP',
              content: {
                parts: [
                  {
                    audioTranscription: {
                      text: 'Hallo',
                      words: [{ word: 'Hallo', endOffset: '0.75s' }],
                    },
                  },
                ],
              },
            },
          ],
        })
      )
      .mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: 'STOP' }] }))
      .mockResolvedValueOnce(Response.json({ candidates: [{ finishReason: 'SAFETY' }] }));
    const stt = new GeminiSttProvider('test', { authenticatedFetch }, 'custom-stt');
    expect(await stt.transcribe(wav, { language: 'de' })).toEqual({
      text: 'Hallo',
      language: 'de',
      words: [{ word: 'Hallo', start: 0, end: 0.75 }],
      segments: [{ text: 'Hallo', start: 0, end: 0.75 }],
    });
    expect(await stt.transcribe(wav)).toMatchObject({ text: '', words: [], segments: [] });
    await expect(stt.transcribe(wav)).rejects.toThrow('Incomplete');
  });
});
