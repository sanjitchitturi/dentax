let context: AudioContext | null = null;

/** Short sine tones. Confirmation is higher. Crossing a reorder point adds a lower tone. */
export function playDispenseTones(input: {
  muted: boolean;
  crossedReorder: boolean;
}): void {
  if (input.muted || typeof window === "undefined") return;
  const AudioContextCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (AudioContextCtor === undefined) return;
  try {
    context ??= new AudioContextCtor();
    const audio = context;
    void audio.resume();
    const start = audio.currentTime + 0.01;
    tone(audio, 880, start, 0.12);
    if (input.crossedReorder) tone(audio, 330, start + 0.16, 0.2);
  } catch {
    // The browser refused the audio graph. The dispense itself still stands.
  }
}

function tone(
  audio: AudioContext,
  frequency: number,
  when: number,
  duration: number,
): void {
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, when);
  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(0.05, when + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
  oscillator.connect(gain);
  gain.connect(audio.destination);
  oscillator.start(when);
  oscillator.stop(when + duration + 0.02);
}
