function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function ensureValidStorage(name: 'localStorage' | 'sessionStorage') {
  const current = (globalThis as Record<string, unknown>)[name] as Partial<Storage> | undefined;
  if (!current || typeof current.clear !== 'function' || typeof current.getItem !== 'function') {
    const polyfill = createMemoryStorage();
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value: polyfill,
    });
    if (typeof window !== 'undefined') {
      Object.defineProperty(window, name, {
        configurable: true,
        writable: true,
        value: polyfill,
      });
    }
  }
}

// Node 26+ sem --localstorage-file expõe localStorage/sessionStorage quebrado (sem clear/getItem)
// em ambientes DOM como happy-dom. Garantimos Storage Web compatível em todos os testes.
if (typeof window !== 'undefined') {
  ensureValidStorage('localStorage');
  ensureValidStorage('sessionStorage');
}
