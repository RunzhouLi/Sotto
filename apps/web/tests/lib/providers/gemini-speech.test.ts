// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { GeminiSttProvider, GeminiTtsProvider } from '@/lib/providers/shared/gemini-speech';
import { getProviderMeta } from '@/lib/providers/tts-registry';
import { getSttProviderMeta, sttUsesTtsCredentials } from '@/lib/providers/stt-registry';
import { captureSottoCredentialDestination } from '@/lib/providers/shared/credential-validation';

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
