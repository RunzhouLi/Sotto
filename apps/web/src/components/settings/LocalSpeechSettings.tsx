'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  nativeQwenVoices,
  nativeQwenNames,
  classicQwenVoices,
  qwenVoice,
  qwenSpeeds,
  type qwenPreset,
} from '@/lib/providers/tts/qwen/voices';
import { Button } from '@/components/ui/Button';
import { LocalSpeechPicker } from './local-speech/LocalSpeechPicker';
import { resumeEndpoint } from '@/app/welcome/session/resume-security';
import styles from './LocalSpeechSettings.module.css';

const speedLabels: Record<(typeof qwenSpeeds)[number], string> = {
  0.75: 'A1',
  0.8: 'A2',
  0.85: 'B1 · Default',
  0.9: 'B2',
  0.95: 'C1',
  1: 'C2 · Original',
};

export interface LocalSpeechSettingsProps {
  initialEndpoint: string;
  initialModel: string;
  initialVoices: string[];
  initialMode: 'local' | 'configured' | 'disabled' | 'google' | 'qwen';
  qwenAvailable: boolean;
  initialQwenPreset: ReturnType<typeof qwenPreset>;
  configuredProviderLabel: string | null;
  configuredModelLabel: string | null;
  selectedProviderLabel: string | null;
  initialUsesConfiguredProvider: boolean;
  canManageSharedSpeech: boolean;
}

export function LocalSpeechSettings({
  initialEndpoint,
  initialModel,
  initialVoices,
  initialMode,
  qwenAvailable,
  initialQwenPreset,
  configuredProviderLabel,
  configuredModelLabel,
  selectedProviderLabel,
  initialUsesConfiguredProvider,
  canManageSharedSpeech,
}: LocalSpeechSettingsProps) {
  const router = useRouter();
  const [endpoint, setEndpoint] = useState(initialEndpoint);
  const [model, setModel] = useState(initialModel);
  const [voices, setVoices] = useState(initialVoices);
  const [engine, setEngine] = useState<'qwen' | 'google'>(
    initialMode === 'qwen' ? 'qwen' : 'google'
  );
  const [voice, setVoice] = useState(initialQwenPreset.voice);
  const [speed, setSpeed] = useState(initialQwenPreset.speed);
  const [selectedMode, setSelectedMode] = useState(initialMode);
  const [usesConfiguredProvider, setUsesConfiguredProvider] = useState(
    initialUsesConfiguredProvider &&
      (initialMode === 'configured' || initialMode === 'google' || initialMode === 'qwen')
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [creditsBlocked, setCreditsBlocked] = useState(false);
  const [creditProvider, setCreditProvider] = useState<string | null>(null);
  const [creditProviderLabel, setCreditProviderLabel] = useState('Speech provider');
  const [canCheckCredits, setCanCheckCredits] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/v1/settings/local-speech', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const status: {
          provider: string | null;
          providerLabel: string;
          creditsBlocked: boolean | null;
          canCheckCredits: boolean;
        } = await response.json();
        if (!controller.signal.aborted) {
          setCreditsBlocked(status.creditsBlocked === true);
          setCreditProvider(status.provider);
          setCreditProviderLabel(status.providerLabel);
          setCanCheckCredits(status.canCheckCredits);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, []);

  async function checkCredits() {
    if (!creditProvider || !canCheckCredits) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch('/api/v1/settings/local-speech', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'check-credits',
          expectedProvider: creditProvider,
        }),
      });
      if (!response.ok) {
        if (response.status === 402) setCreditsBlocked(true);
        throw new Error(
          response.status === 402
            ? `${creditProviderLabel} credits are still exhausted. Select local speech or disable audio to continue.`
            : `Could not verify ${creditProviderLabel} speech. Refresh Settings and check the saved key before trying again.`
        );
      }
      setCreditsBlocked(false);
      setMessage(
        `${creditProviderLabel} speech checked successfully. Your speech selection has not changed.`
      );
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not verify speech.');
    } finally {
      setBusy(false);
    }
  }

  async function save(mode: LocalSpeechSettingsProps['initialMode']) {
    setError('');
    setMessage('');
    const voiceIds = voices.map((voice) => voice.trim());
    if (
      mode === 'local' &&
      (!resumeEndpoint(endpoint.trim()) ||
        !model.trim() ||
        voiceIds.length < 2 ||
        voiceIds.length > 8 ||
        voiceIds.join(',').length > 512 ||
        voiceIds.some((voice) => !voice) ||
        new Set(voiceIds).size !== voiceIds.length)
    ) {
      setError('Use a valid speech endpoint and model, and choose 2 to 8 distinct voices.');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/v1/settings/local-speech', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          mode === 'local'
            ? {
                mode,
                endpoint: endpoint.trim(),
                model: model.trim(),
                voices: voiceIds,
              }
            : mode === 'qwen'
              ? { mode, voice, speed }
              : { mode }
        ),
      });
      if (!response.ok)
        throw new Error('Could not change the speech selection. Check the settings and try again.');
      setSelectedMode(mode);
      setUsesConfiguredProvider(mode === 'configured');
      setMessage(
        mode === 'qwen'
          ? `Qwen selected with ${voice} at ${speed}×.`
          : mode === 'google'
            ? 'Gemini selected for your profile.'
            : mode === 'local'
              ? 'Local speech selected for your profile.'
              : mode === 'disabled'
                ? 'Audio disabled for your profile.'
                : `${configuredProviderLabel} selected with its configured default model.`
      );
      router.refresh();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : 'Could not change the speech selection.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.root} aria-labelledby="local-speech-title">
      <h2 id="local-speech-title" className={styles.title}>
        Speech selection
      </h2>
      <p className={styles.description}>
        This selection applies to your profile.{' '}
        {canManageSharedSpeech
          ? 'Listen to local voices before saving. Your cloud settings stay saved.'
          : 'Use configured speech or disable audio.'}
      </p>
      <p role="status">
        {selectedMode === 'disabled'
          ? 'Audio disabled. Text learning continues; listening and speaking are skipped.'
          : selectedMode === 'local'
            ? 'Local speech is selected.'
            : !usesConfiguredProvider && (selectedMode === 'google' || selectedMode === 'qwen')
              ? `Selected speech: ${selectedMode === 'google' ? 'Google Gemini' : 'Qwen'}.`
              : usesConfiguredProvider && configuredProviderLabel
                ? `Configured speech: ${configuredProviderLabel}.`
                : selectedProviderLabel
                  ? `Selected speech: ${selectedProviderLabel}.`
                  : 'No speech provider selected.'}
      </p>
      <div className={styles.engine}>
        <label htmlFor="reading-engine">Reading engine</label>
        <select
          id="reading-engine"
          value={engine}
          disabled={busy}
          onChange={(event) => setEngine(event.target.value === 'qwen' ? 'qwen' : 'google')}
        >
          <option value="google">Gemini</option>
          <option value="qwen" disabled={!qwenAvailable}>
            Qwen
          </option>
        </select>
        {!qwenAvailable && (
          <p className={styles.description}>
            Qwen is unavailable because DASHSCOPE_API_KEY is missing on the server.
          </p>
        )}
        {engine === 'qwen' && (
          <>
            <label htmlFor="qwen-voice">Qwen voice</label>
            <select
              id="qwen-voice"
              value={voice}
              disabled={busy || !qwenAvailable}
              onChange={(event) => setVoice(qwenVoice(event.target.value))}
            >
              <optgroup label="Qwen Audio 3.1 · Native speed">
                {nativeQwenVoices.map((id) => (
                  <option key={id} value={id}>
                    {nativeQwenNames[id]}
                  </option>
                ))}
              </optgroup>
              <optgroup label="Qwen3 · Pitch-preserving speed">
                {classicQwenVoices.map((id) => (
                  <option key={id}>{id}</option>
                ))}
              </optgroup>
            </select>
            <label htmlFor="qwen-speed">Qwen speech speed</label>
            <select
              id="qwen-speed"
              value={speed}
              disabled={busy || !qwenAvailable}
              onChange={(event) => {
                const value = Number(event.target.value);
                setSpeed(qwenSpeeds.find((rate) => rate === value) ?? speed);
              }}
            >
              {qwenSpeeds.map((rate) => (
                <option key={rate} value={rate}>
                  {rate.toFixed(2)}× · {speedLabels[rate]}
                </option>
              ))}
            </select>
            <p className={styles.description}>
              Applies to new Qwen audio. Player speed is separate.
            </p>
          </>
        )}
        <Button
          onClick={() => void save(engine)}
          disabled={
            busy ||
            (engine === 'qwen' && !qwenAvailable) ||
            (engine === selectedMode &&
              (engine === 'google' ||
                (voice === initialQwenPreset.voice && speed === initialQwenPreset.speed)))
          }
        >
          Save reading engine
        </Button>
      </div>
      {creditsBlocked && (
        <p role="alert" className={styles.error}>
          {creditProviderLabel} credits are exhausted. Audio generation is blocked for this
          provider.{' '}
          {canManageSharedSpeech && canCheckCredits
            ? 'Select local speech, disable audio, or restore credits and check them below.'
            : canManageSharedSpeech
              ? 'Select local speech or disable audio to continue. This provider does not support a credit check in Settings.'
              : 'Disable audio to continue with text learning.'}
        </p>
      )}
      {canManageSharedSpeech && (
        <LocalSpeechPicker
          endpoint={endpoint}
          model={model}
          voices={voices}
          disabled={busy}
          onChange={(draft) => {
            if (draft.endpoint !== undefined) setEndpoint(draft.endpoint);
            if (draft.model !== undefined) setModel(draft.model);
            if (draft.voices !== undefined) setVoices(draft.voices);
          }}
        />
      )}
      {canManageSharedSpeech && canCheckCredits && (
        <>
          <p className={styles.description}>
            After adding credits, check {creditProviderLabel} speech with one short audio request.
            This uses the selected account and does not change your speech selection.
          </p>
          <Button variant="secondary" onClick={() => void checkCredits()} disabled={busy}>
            Check {creditProviderLabel} credits
          </Button>
        </>
      )}
      <div className={styles.actions}>
        {canManageSharedSpeech && (
          <Button onClick={() => void save('local')} loading={busy} disabled={busy}>
            Use local speech
          </Button>
        )}
        <Button
          variant="secondary"
          onClick={() => void save('configured')}
          disabled={
            busy || usesConfiguredProvider || !configuredProviderLabel || !configuredModelLabel
          }
        >
          {configuredProviderLabel ? (
            <>
              {selectedMode === 'disabled' ? 'Turn on' : 'Use'} {configuredProviderLabel} default (
              {configuredModelLabel ?? 'No compatible model'})
            </>
          ) : (
            'No configured speech provider'
          )}
        </Button>
        <Button
          variant="ghost"
          onClick={() => void save('disabled')}
          disabled={busy || selectedMode === 'disabled'}
        >
          Disable audio
        </Button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
    </section>
  );
}
