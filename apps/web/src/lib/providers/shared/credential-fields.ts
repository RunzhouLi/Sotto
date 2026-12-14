import type { CredentialScope } from '@/lib/sidedoor/access/state/state';
import {
  providerCredentials,
  providerIdentity,
  type ProviderModality,
} from 'thesidedoor-core/providers/catalog';

/** Preserve the existing settings form shape while sharing provider credential definitions. */
export function providerCredentialForm(provider: string, modality: ProviderModality) {
  const metadata = providerCredentials(provider, modality);
  return {
    getApiKeyUrl: metadata.helpUrl,
    fields: metadata.fields.map((field) => ({
      key: field.id,
      label: field.label,
      placeholder: field.placeholder ?? '',
      ...(field.kind === 'number' ? { type: 'number' as const } : {}),
      ...(!field.required ? { optional: true } : {}),
    })),
  };
}

/** The AI settings section also holds credentials for transcription-only providers. */
export function aiCredentialForm(provider: string) {
  const modality = providerIdentity(provider).modalities.includes('text')
    ? 'text'
    : 'transcription';
  return providerCredentialForm(provider, modality);
}

// Google's catalog exposes a single API key format. Speech keeps its own BYOK slot.
export function credentialModality(scope: CredentialScope, provider: string): ProviderModality {
  if (provider === 'google' && (scope === 'tts' || scope === 'stt')) return 'text';
  if (scope === 'storage') return 'storage';
  if (scope === 'stt') return 'transcription';
  if (scope === 'tts') return 'speech';
  if (scope === 'ai')
    return providerIdentity(provider).modalities.includes('text') ? 'text' : 'transcription';
  return scope;
}
