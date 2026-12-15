import { counters } from '../../redis';

const pacificDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' });

export function geminiTtsDayKey(model: string, at: number) {
  return `gemini-tts:daily:${model}:${pacificDate.format(at)}`;
}

export async function remainingGeminiTtsRequests(model: string, at: number) {
  return Math.max(0, 100 - (await counters.get(geminiTtsDayKey(model, at))));
}
