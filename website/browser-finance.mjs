/** Keep the production date validators without journal persistence or providers. */
export function portableFinanceDates(source, arithmeticPath) {
  const start = source.indexOf('export const journalToday');
  const end = source.indexOf('\nexport function sourceOf(', start);
  if (start < 0 || end < 0) throw new Error('Finance date validator boundary changed.');
  return `import {fail} from ${JSON.stringify(arithmeticPath)};\n${source.slice(start, end)}\n`;
}
