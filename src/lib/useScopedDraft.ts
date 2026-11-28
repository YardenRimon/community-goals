import * as React from 'react';

export function useScopedDraft<T>(key: string | null, parse: (value: string) => T | null) {
  const [edits, setEdits] = React.useState<Record<string, T | null>>({});
  const stored = React.useMemo(() => {
    if (!key) return null;
    try {
      const value = localStorage.getItem(key);
      return value === null ? null : parse(value);
    } catch {
      return null;
    }
  }, [key, parse]);

  const value = key && Object.hasOwn(edits, key) ? edits[key] : stored;
  function setValue(next: T | null) {
    if (!key) return;
    setEdits((previous) => ({ ...previous, [key]: next }));
    try {
      if (next === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // Continue with the in-memory draft if storage is unavailable.
    }
  }
  return [value, setValue] as const;
}
