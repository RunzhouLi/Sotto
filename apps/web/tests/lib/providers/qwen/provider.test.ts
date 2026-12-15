// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QwenTtsProvider } from '@/lib/providers/tts/qwen/provider';
import { ttsTone } from '../../../helpers/runtime/tts-tone';
import { qwenPreset, qwenVoiceModel } from '@/lib/providers/tts/qwen/voices';
import { qwenConnection } from '@/lib/providers/tts/qwen/config';
import { createProviderTransport } from 'thesidedoor-core/providers/transport';

const quota = vi.hoisted(() => vi.fn(async () => ({ allowed: true, resetAt: 0 })));
const wait = vi.hoisted(() => vi.fn());
vi.mock('@/lib/redis', () => ({ checkRateLimit: quota }));
vi.mock('node:timers/promises', () => ({ setTimeout: wait }));
const audio = ttsTone();
const host = 'dashscope-result-bj.oss-cn-beijing.aliyuncs.com';
const success = () =>
  Response.json({
    output: { finish_reason: 'stop', audio: { url: `http://${host}/test.wav?signature=test` } },
  });

function fixture(id?: string) {
  vi.stubEnv('DASHSCOPE_API_KEY', 'fixture');
  const preset = qwenPreset(id);
  const connection = qwenConnection(qwenVoiceModel(preset.voice));
  const implementation = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => success());
  const transport = createProviderTransport({
    rules: [{ method: 'POST', url: connection.endpoint }],
    admit: async () => {},
    implementation,
  });
  const downloadMedia = vi.fn(async () => audio);
  const provider = new QwenTtsProvider(connection, transport, { downloadMedia }, preset);
  return { implementation, downloadMedia, provider };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('Qwen speech', () => {
  it('uses the Beijing credential only on the API and downloads German WAV over HTTPS', async () => {
    const test = fixture();
    const result = await test.provider.generateSpeech({
      voiceId: 'Lenn',
      text: '[laughs]Guten Morgen.',
      language: 'de-DE',
    });
    expect(test.provider.renderSpeed).toBe(0.85);
    expect(result.length / audio.length).toBeCloseTo(1 / 0.85, 1);
    const request = new Request(...test.implementation.mock.calls[0]);
    expect(request.url).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation'
    );
    expect(request.headers.get('authorization')).toBe('Bearer fixture');
    expect(await request.json()).toEqual({
      model: 'qwen3-tts-flash',
      input: { text: 'Guten Morgen.', voice: 'Lenn', language_type: 'German' },
    });
    expect(test.downloadMedia).toHaveBeenCalledWith(`https://${host}/test.wav?signature=test`, {
      signal: expect.any(AbortSignal),
    });
    expect(test.provider.getVoiceId('HOST')).toBe('Lenn');
    expect(test.provider.getVoiceId('EXPERT')).not.toBe('Lenn');
  });

  it('requests German native speed once and never stretches the result twice', async () => {
    const test = fixture('xunanchuan_v3.1');
    const voiceId = test.provider.getVoiceId('HOST');
    expect(test.provider.getVoiceId('EXPERT')).toMatch(/_v3[.]1$/);
    expect(
      await test.provider.generateSpeech({ voiceId, text: 'Guten Tag.', language: 'de-DE' })
    ).toEqual(audio);
    const request = new Request(...test.implementation.mock.calls[0]);
    expect(request.url).toBe(
      'https://dashscope.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer'
    );
    expect(await request.json()).toEqual({
      model: 'qwen-audio-3.1-tts-flash',
      input: {
        text: 'Guten Tag.',
        voice: 'xunanchuan_v3.1',
        language_hints: ['de'],
        format: 'wav',
        sample_rate: 24000,
        rate: 0.85,
      },
    });
    expect(quota).toHaveBeenCalledWith('qwen-tts:qwen-audio-3.1-tts-flash', 180, 60);
    await expect(test.provider.generateSpeech({ voiceId: 'Lenn', text: 'Hi' })).rejects.toThrow(
      /voice/
    );
  });

  it('keeps the original WAV for an explicit full-speed preset', async () => {
    const test = fixture('Serena@1');
    const voiceId = test.provider.getVoiceId('HOST');
    expect(voiceId).toBe('Serena');
    expect(await test.provider.generateSpeech({ voiceId, text: 'Hallo' })).toEqual(audio);
  });

  it('counts attempts only against Qwen and honors Retry-After with exponential backoff', async () => {
    const test = fixture();
    test.implementation
      .mockResolvedValueOnce(new Response('busy', { status: 429, headers: { 'retry-after': '5' } }))
      .mockResolvedValueOnce(new Response('busy', { status: 429 }));
    const onDispatch = vi.fn();
    const onSettled = vi.fn();
    await test.provider.generateSpeech({ text: 'Hallo', voiceId: 'Serena', onDispatch, onSettled });
    expect(onDispatch).toHaveBeenCalledTimes(3);
    expect(onSettled).toHaveBeenCalledTimes(3);
    expect(quota.mock.calls).toEqual(Array(3).fill(['qwen-tts:qwen3-tts-flash', 180, 60]));
    expect(wait.mock.calls.map((args) => args[0])).toEqual([5000, 2000]);
  });

  it('stops after three retries without including response bodies in errors', async () => {
    const test = fixture();
    test.implementation.mockImplementation(async () => new Response('private', { status: 429 }));
    await expect(test.provider.generateSpeech({ text: 'Hallo', voiceId: 'Lenn' })).rejects.toThrow(
      /^Qwen speech request failed \(429\)$/
    );
    expect(test.implementation).toHaveBeenCalledTimes(4);
  });

  it('rejects invalid voices, incomplete responses and invalid media', async () => {
    const test = fixture();
    const params = { text: 'Hallo', voiceId: 'Lenn' };
    await expect(test.provider.generateSpeech({ ...params, voiceId: 'Kore' })).rejects.toThrow(
      /voice/
    );
    expect(test.implementation).not.toHaveBeenCalled();
    test.implementation.mockResolvedValueOnce(Response.json({ output: {} }));
    await expect(test.provider.generateSpeech(params)).rejects.toThrow(/Incomplete/);
    test.downloadMedia.mockResolvedValueOnce(Buffer.from('not audio'));
    await expect(test.provider.generateSpeech(params)).rejects.toThrow(/WAV/);
  });

  it('restricts workspace endpoints to Beijing', () => {
    vi.stubEnv('DASHSCOPE_API_KEY', 'fixture');
    vi.stubEnv('DASHSCOPE_WORKSPACE_ID', 'ws-123');
    expect(new URL(qwenConnection().endpoint).hostname).toBe('ws-123.cn-beijing.maas.aliyuncs.com');
    vi.stubEnv('DASHSCOPE_WORKSPACE_ID', 'external.test/');
    expect(qwenConnection).toThrow(/workspace/);
  });
});
