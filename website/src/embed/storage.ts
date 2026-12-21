// All product preferences and drafts in the website frame are ephemeral and
// isolated from the website and desktop app's native Web Storage objects.
function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: key => values.get(String(key)) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => {
      values.delete(String(key));
    },
    setItem: (key, value) => {
      values.set(String(key), String(value));
    },
  };
}
export const localStorage = memoryStorage();
export const sessionStorage = memoryStorage();
