import { useEffect, useState } from 'react';

const STORAGE_KEY = 'secondu.developerMode';
const listeners = new Set<() => void>();

export function readDeveloperMode(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDeveloperMode(enabled: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(enabled));
  } catch {
    /* Ignore storage failures in restricted contexts. */
  }
  for (const listener of listeners) listener();
}

export function useDeveloperMode(): [boolean, (enabled: boolean) => void] {
  const [enabled, setEnabled] = useState(readDeveloperMode);
  useEffect(() => {
    const sync = () => setEnabled(readDeveloperMode());
    listeners.add(sync);
    addEventListener('storage', sync);
    return () => {
      listeners.delete(sync);
      removeEventListener('storage', sync);
    };
  }, []);
  return [enabled, setDeveloperMode];
}
