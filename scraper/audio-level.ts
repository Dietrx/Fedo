/**
 * How loud the captured audio is RIGHT NOW, so a recording can be cut in a pause instead of in the middle of a word.
 *
 * Measured in the browser (2026-12-06): with fixed windows 6 of 50 words came back wrong, every one of them at a
 * window edge ("I want to | talk about something" → "I want to. Like outsourcing"). A speech model cannot repair a
 * word it only got half of.
 *
 * The analyser only listens: it is never connected to the speakers, so playback is untouched. A context the browser
 * keeps suspended (no user gesture on the page yet) reports no level → the caller keeps its fixed windows.
 */
export interface Meter {
  /** RMS of the last few dozen milliseconds, or undefined when it cannot be measured right now. */
  level(): number | undefined;
  close(): void;
}

export function createMeter(stream: MediaStream): Meter | undefined {
  try {
    if (typeof AudioContext !== "function") return undefined;
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048; // ≈ 43 ms at 48 kHz
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    return {
      level() {
        if (ctx.state !== "running") return undefined;
        analyser.getFloatTimeDomainData(samples);
        let sum = 0;
        for (const s of samples) sum += s * s;
        return Math.sqrt(sum / samples.length);
      },
      close() {
        try {
          source.disconnect();
        } catch {
          // already gone
        }
        void ctx.close().catch(() => {});
      },
    };
  } catch {
    return undefined;
  }
}
