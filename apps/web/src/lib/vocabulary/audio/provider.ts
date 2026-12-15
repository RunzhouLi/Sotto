import { createHash } from 'node:crypto';
import { prismaUnfiltered as prisma } from '../../prisma';
import { getAutoModelConfig } from '../../auto-model-config';
import {
  resolveTtsProvider,
  selectedTtsModel,
  selectTtsProviderId,
  getConfiguredTtsProviderId,
  ttsCacheIdentity,
} from '../../providers/tts';
import type { SottoProviderExecution } from '../../sidedoor/credentials/runtime/provider-execution';
import { VocabularyStudyNotFound, VocabularyStudyUnavailable } from '../study-state';
import { getServerInfra } from '../../server-config';

export async function resolveVocabularyAudio(
  courseId: string,
  text: string,
  execution: SottoProviderExecution
) {
  const course = await prisma.course.findFirst({
    where: { id: courseId, userId: execution.userId },
    select: {
      targetLang: true,
      user: { select: { preferredTtsProvider: true, preferredTtsModel: true } },
    },
  });
  if (!course) throw new VocabularyStudyNotFound('Course not found.');
  if (course.user.preferredTtsProvider === 'disabled')
    throw new VocabularyStudyUnavailable('Audio is disabled. Enable speech in Settings.');
  const settings = await getAutoModelConfig();
  await getServerInfra();
  const providerId = selectTtsProviderId(
    course.user.preferredTtsProvider,
    getConfiguredTtsProviderId()
  );
  const resolved = await resolveTtsProvider({
    userId: execution.userId,
    execution,
    episodeId: `vocabulary:${courseId}`,
    requestedProvider: providerId,
    requestedModel: selectedTtsModel(course.user, providerId, settings.model),
    language: course.targetLang,
  }).catch((error: unknown) => {
    throw new VocabularyStudyUnavailable(
      'Pronunciation is unavailable. Check the selected speech provider in Settings.',
      { cause: error }
    );
  });
  const { provider } = resolved;
  const voiceId = provider.getVoiceId(
    'HOST',
    `vocabulary:${courseId}`,
    undefined,
    course.targetLang
  );
  const fingerprint = createHash('sha256')
    .update(
      JSON.stringify([
        'vocabulary-audio-v1',
        ttsCacheIdentity(provider),
        provider.getModelId(),
        voiceId,
        course.targetLang,
        text,
      ])
    )
    .digest('hex');
  return { provider, voiceId, fingerprint, language: course.targetLang };
}
