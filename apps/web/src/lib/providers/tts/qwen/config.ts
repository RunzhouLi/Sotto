import type { Prisma } from '@/generated/prisma/client';
import { qwenSpeaker, qwenPreset, nativeQwenModel, qwenModel } from './voices';

export function qwenConfigured() {
  return Boolean(process.env.DASHSCOPE_API_KEY?.trim());
}

export function qwenConnection(model: string = qwenModel) {
  const apiKey = process.env.DASHSCOPE_API_KEY?.trim();
  if (!apiKey) throw new Error('DASHSCOPE_API_KEY is not configured.');
  const workspace = process.env.DASHSCOPE_WORKSPACE_ID?.trim();
  if (workspace && !/^[a-zA-Z0-9][a-zA-Z0-9-]{0,62}$/.test(workspace))
    throw new Error('Invalid DashScope workspace ID.');
  const host = workspace ? `${workspace}.cn-beijing.maas.aliyuncs.com` : 'dashscope.aliyuncs.com';
  return {
    apiKey,
    model,
    endpoint:
      model === nativeQwenModel
        ? `https://${host}/api/v1/services/audio/tts/SpeechSynthesizer`
        : `https://${host}/api/v1/services/aigc/multimodal-generation/generation`,
  };
}

export async function qwenProfile(database: Prisma.TransactionClient, userId: string) {
  const preference = await database.userVoicePreference.findUnique({
    where: { userId_speaker: { userId, speaker: qwenSpeaker } },
    select: { voiceId: true },
  });
  return qwenPreset(preference?.voiceId);
}
