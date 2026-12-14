import { NextRequest } from 'next/server';
import { expect, it, vi } from 'vitest';
import { GET } from '@/app/api/v1/stt-providers/route';

vi.mock('@/lib/api-keys', () => ({ authenticateRequest: async () => ({ userId: 'owner' }) }));
vi.mock('@/lib/byok', () => ({
  getSharedByokKey: async (_user: string, provider: string) =>
    provider === 'google' ? { apiKey: 'test' } : null,
  getSharedAiKey: async () => null,
}));
vi.mock('@/lib/server-config', () => ({ getServerInfra: async () => ({}) }));
vi.mock('@/lib/auto-model-config', () => ({
  getAutoModelConfig: async () => ({}),
  resolveSttIncludedModels: () => [],
}));

it('lists Gemini transcription for a saved speech key', async () => {
  const response = await GET(new NextRequest('http://localhost/api/v1/stt-providers'));
  expect(await response.json()).toMatchObject({
    configuredProviders: ['google'],
    isByok: true,
    includedModels: [{ id: 'google:gemini-transcribe-1' }],
  });
});
