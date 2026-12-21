export function selectPersonalContext(
  facts: Array<{ id: string; statement: string; status: string; kind: string }>,
  prompt: string,
  options?: { baseline?: boolean },
): string[];
