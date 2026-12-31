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
  // If the key ever changes, reload from the new key instead of writing
  // the previous key's value over it. React's adjust-state-on-prop-change
  // pattern (state, not refs during render — react-hooks/refs).
  const [prevKey, setPrevKey] = useState(key);
  if (prevKey !== key) {
    setPrevKey(key);
    setState(load(key, defaultValue));
  }

  // Latest default for the save effect, without re-running it whenever a
  // caller passes an inline [] / {} default (new identity every render).
  const defaultRef = useRef(defaultValue);
  useEffect(() => { defaultRef.current = defaultValue; });

  useEffect(() => {
    const serialized = serialize(state);
    if (serialized === persistedRef.current) return;
    // Key just changed (or value already stored): state was loaded from
    // this key, so rewriting it would only risk a quota warning.
    if (serialize(load(key, defaultRef.current)) === serialized) {
      persistedRef.current = serialized;
      return;
    }
    // save() handles quota/other failures centrally (warning banner).
    if (save(key, state)) persistedRef.current = serialized;
  }, [key, state]);

  return [state, setState];
}
