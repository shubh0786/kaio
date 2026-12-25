import { useState, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { load, save } from './storage';

function serialize(value: unknown): string {
  try {
    return JSON.stringify(value) ?? 'null';
  } catch {
    return '';
  }
}

export function useLocalStorage<T>(key: string, defaultValue: T): [T, Dispatch<SetStateAction<T>>] {
  const [initial] = useState(() => {
    const value = load(key, defaultValue);
    return { value, serialized: serialize(value) };
  });
  const [state, setState] = useState<T>(initial.value);
  // Serialized value already in storage; skip rewriting it on mount so a
  // full device doesn't raise a save warning before the user changes anything.
  const persistedRef = useRef(initial.serialized);

  useEffect(() => {
    const serialized = serialize(state);
    if (serialized === persistedRef.current) return;
    // save() handles quota/other failures centrally (warning banner).
    if (save(key, state)) persistedRef.current = serialized;
  }, [key, state]);

  return [state, setState];
}
