// Vitest setup: guarantee a working localStorage in every environment.
//
// Background: Node 22.4+ ships an experimental file-backed global
// `localStorage` that shadows jsdom's implementation. Without
// `--localstorage-file` it has no working methods (`clear` is missing),
// so `localStorage.clear()` in `src/__tests__/*.test.ts` throws
// `TypeError: localStorage.clear is not a function` (95 failures on Node 25).
// jsdom only provides its own localStorage for non-opaque origins, which is
// not guaranteed here — so install a small in-memory Web Storage stub when
// the global one is missing or broken. Tests that assert persistence behavior
// only need the standard Storage surface.
const broken =
  typeof globalThis.localStorage === 'undefined' ||
  typeof (globalThis.localStorage as unknown as { clear?: unknown }).clear !== 'function';

if (broken) {
  const store = new Map<string, string>();

  const stub: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string): string | null {
      return store.has(key) ? (store.get(key) as string) : null;
    },
    key(index: number): string | null {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };

  Object.defineProperty(globalThis, 'localStorage', {
    value: stub,
    writable: true,
    configurable: true,
  });
}
