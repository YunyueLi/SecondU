import type { Fact } from '../shared/contracts';
import { selectPersonalContext } from '../shared/personal-context.mjs';
/** Selects relevant confirmed personal context for a task prompt. */
export function selectTaskContext(facts: Fact[], prompt: string): string[] {
  return selectPersonalContext(facts, prompt);
}
export function selectDigitalTwinContext(facts: Fact[], prompt: string): string[] {
  return selectPersonalContext(facts, prompt, { baseline: true });
}
