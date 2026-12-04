/** Tiny string helpers shared by every view. All dynamic text goes through `esc` before it reaches innerHTML. */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pct = (score: number) => `${Math.round(score * 100)}%`;
export const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** The Fedo eye (same mark as the extension icon): almond outline + pupil. `currentColor` for the outline. */
export const EYE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12c2.6-4.2 6-6.3 10-6.3s7.4 2.1 10 6.3c-2.6 4.2-6 6.3-10 6.3S4.6 16.2 2 12z" fill="var(--surface)" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="3.6" fill="var(--cat-political)"/></svg>`;
export const CLOSE = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>`;
