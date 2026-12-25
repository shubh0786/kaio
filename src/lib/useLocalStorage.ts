import { useState, useEffect, type Dispatch, type SetStateAction } from 'react';
import { safeSetItem } from './storage';

export function useLocalStorage<T>(key: string, defaultValue: T): [T, Dispatch<SetStateAction<T>>] {
  const [state, setState] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : defaultValue;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    safeSetItem(key, JSON.stringify(state));
  }, [key, state]);

  return [state, setState];
}
