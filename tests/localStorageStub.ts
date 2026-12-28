/**
 * Minimal in-memory localStorage stub for node:test.
 * Install before calling any src/lib storage code (it reads the bare
 * `localStorage` global at call time, not import time).
 */
export class LocalStorageStub {
  private map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  clear(): void {
    this.map.clear();
  }

  /** Raw physical-key read bypassing any prototype shim (beta tests). */
  peek(key: string): string | null {
    return this.map.get(key) ?? null;
  }
}

export function installLocalStorageStub(): LocalStorageStub {
  const stub = new LocalStorageStub();
  (globalThis as { localStorage: unknown }).localStorage = stub;
  return stub;
}
