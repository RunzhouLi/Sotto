/** One second of 440 Hz, matching DashScope's mono PCM WAV format. */
export function ttsTone() {
  const wav = Buffer.alloc(44 + 48000);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(24000, 24);
  wav.writeUInt32LE(48000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(48000, 40);
  for (let index = 0; index < 24000; index++)
    wav.writeInt16LE(
      Math.round(10000 * Math.sin((2 * Math.PI * 440 * index) / 24000)),
      44 + 2 * index
    );
  return wav;
}
