// jest-dom adds custom matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom/vitest';
import { act } from '@testing-library/react';
import './__mocks__/resizeObserverMock';
import { deserialize, serialize } from 'node:v8';
import { resetThemeStore } from './theme/theme';

// Jest (CRA) applied the node-module manual mocks in src/__mocks__ automatically; Vitest needs them registered.
vi.mock('reactflow', () => import('./__mocks__/reactflow'));

// The ELK layout engine is large and CPU-heavy. A UML diagram without saved positions lays itself
// out on load, so running the real engine in every diagram test slows the whole parallel run until
// unrelated tests time out. By default classes keep their positions; tests of the layout itself
// call vi.unmock('…/utils/umlElkLayout') or mock it with their own results.
vi.mock('./utils/umlElkLayout', async importOriginal => ({
  ...(await importOriginal<typeof import('./utils/umlElkLayout')>()),
  computeUmlElkLayout: () => Promise.resolve({ positions: new Map(), routes: new Map(), groups: [] }),
}));

// Testing Library's waitFor only advances fake timers when it finds a global `jest`.
(globalThis as any).jest = { advanceTimersByTime: (ms: number) => vi.advanceTimersByTime(ms) };

/**
 * Node 26 exposes a process-wide Web Storage backed by `--localstorage-file`. Vitest workers
 * inherit the same file, so one test's `localStorage.clear()` wipes another file's saved UML
 * layout. Each jsdom environment gets its own in-memory store instead. The store is a real
 * `Storage` object, so `Object.keys(localStorage)` and spies on `Storage.prototype` still work.
 */
const memoryStores = new WeakMap<Storage, Map<string, string>>();
const nativeStorage = {
  length: Object.getOwnPropertyDescriptor(Storage.prototype, 'length'),
  getItem: Storage.prototype.getItem,
  setItem: Storage.prototype.setItem,
  removeItem: Storage.prototype.removeItem,
  clear: Storage.prototype.clear,
  key: Storage.prototype.key,
};

function memoryStore(storage: Storage): Map<string, string> | undefined {
  return memoryStores.get(storage);
}

function setStoredKey(storage: Storage, key: string, value: string) {
  Object.defineProperty(storage, key, {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  });
}

Object.defineProperty(Storage.prototype, 'length', {
  configurable: true,
  get() {
    return memoryStore(this)?.size ?? nativeStorage.length?.get?.call(this) ?? 0;
  },
});
Storage.prototype.getItem = function getItem(key: string) {
  const store = memoryStore(this);
  if (!store) return nativeStorage.getItem.call(this, key);
  const value = store.get(String(key));
  return value === undefined ? null : value;
};
Storage.prototype.setItem = function setItem(key: string, value: string) {
  const store = memoryStore(this);
  if (!store) {
    nativeStorage.setItem.call(this, key, value);
    return;
  }
  const storedKey = String(key);
  const storedValue = String(value);
  store.set(storedKey, storedValue);
  setStoredKey(this, storedKey, storedValue);
};
Storage.prototype.removeItem = function removeItem(key: string) {
  const store = memoryStore(this);
  if (!store) {
    nativeStorage.removeItem.call(this, key);
    return;
  }
  const storedKey = String(key);
  store.delete(storedKey);
  delete (this as unknown as Record<string, unknown>)[storedKey];
};
Storage.prototype.clear = function clear() {
  const store = memoryStore(this);
  if (!store) {
    nativeStorage.clear.call(this);
    return;
  }
  for (const storedKey of store.keys()) {
    delete (this as unknown as Record<string, unknown>)[storedKey];
  }
  store.clear();
};
Storage.prototype.key = function key(index: number) {
  const store = memoryStore(this);
  if (!store) return nativeStorage.key.call(this, index);
  return [...store.keys()][index] ?? null;
};

function createMemoryStorage(): Storage {
  const storage = Object.create(Storage.prototype) as Storage;
  memoryStores.set(storage, new Map());
  return storage;
}

function installMemoryStorage(name: 'localStorage' | 'sessionStorage') {
  const storage = createMemoryStorage();
  Object.defineProperty(globalThis, name, { configurable: true, enumerable: true, value: storage });
  if (typeof window !== 'undefined') {
    Object.defineProperty(window, name, { configurable: true, enumerable: true, value: storage });
  }
}

installMemoryStorage('localStorage');
installMemoryStorage('sessionStorage');

function bytesFromDataUrl(dataUrl: string): Uint8Array {
  const encoded = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = globalThis.atob(encoded);
  return Uint8Array.from(binary, char => char.codePointAt(0) ?? 0);
}

// jsdom's Blob has no text() or arrayBuffer(). readAsDataURL is the reader it still provides.
function readBlobBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      resolve(bytesFromDataUrl(dataUrl));
    };
    reader.onerror = () => {
      reject(new Error(reader.error?.message || 'Failed to read blob'));
    };
    reader.readAsDataURL(blob);
  });
}
Blob.prototype.arrayBuffer ??= async function (this: Blob) {
  const bytes = await readBlobBytes(this);
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
};
Blob.prototype.text ??= async function (this: Blob) {
  const bytes = await readBlobBytes(this);
  return new TextDecoder().decode(bytes);
};

// Set up environment variables for tests
process.env.REACT_APP_API_BASE_URL = process.env.REACT_APP_API_BASE_URL || 'http://localhost:9811';
process.env.REACT_APP_ENV = process.env.REACT_APP_ENV || 'local';
const nativeStructuredClone = globalThis.structuredClone;
globalThis.structuredClone = (val: any) => {
  if (typeof nativeStructuredClone === 'function') {
    return nativeStructuredClone(val);
  }
  return deserialize(serialize(val));
};

afterEach(() => {
  act(() => {
    resetThemeStore();
  });
});