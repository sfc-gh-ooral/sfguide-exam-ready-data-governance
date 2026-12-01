// Sample-mode response time per staged step, in ms. Live calls measured on this data are listed in the
// README; these sit in the 4–8 s range so the staged progress reads like a real interaction.
export const SAMPLE_DELAY_MS = { classify: 5200, compare: 4600, access: 5400, summarize: 7200 } as const;
/** Sample delay with ±0.6 s of jitter. */
export const jitter = (ms: number) => ms + Math.round((Math.random() - 0.5) * 1200);
