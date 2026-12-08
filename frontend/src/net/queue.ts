"use client";
/**
 * Outbox for messages typed while offline (PLAN §8). IndexedDB when available, localStorage
 * otherwise. Items are flushed in order when the browser comes back online.
 */
export type OutboxItem = { id: string; text: string; mode: "chat" | "voice"; localId: string; at: number };

const DB = "musika";
const STORE = "outbox";
const LS_KEY = "musika-outbox";

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

const lsRead = (): OutboxItem[] => {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) ?? "[]") as OutboxItem[];
  } catch {
    return [];
  }
};
const lsWrite = (items: OutboxItem[]) => localStorage.setItem(LS_KEY, JSON.stringify(items));

export async function enqueue(item: Omit<OutboxItem, "id" | "at">): Promise<OutboxItem> {
  const full: OutboxItem = { ...item, id: `ob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, at: Date.now() };
  const ok = await withStore("readwrite", (s) => s.put(full));
  if (ok === null) lsWrite([...lsRead(), full]);
  return full;
}

export async function list(): Promise<OutboxItem[]> {
  const items = await withStore<OutboxItem[]>("readonly", (s) => s.getAll() as IDBRequest<OutboxItem[]>);
  return (items ?? lsRead()).sort((a, b) => a.at - b.at);
}

export async function remove(id: string) {
  const ok = await withStore("readwrite", (s) => s.delete(id));
  if (ok === null) lsWrite(lsRead().filter((i) => i.id !== id));
}

let flushing = false;
/** Send queued items in order; stops at the first failure (still offline). */
export async function flush(send: (item: OutboxItem) => Promise<void>) {
  if (flushing) return;
  flushing = true;
  try {
    for (const item of await list()) {
      if (!navigator.onLine) break;
      try {
        await send(item);
        await remove(item.id);
      } catch {
        break;
      }
    }
  } finally {
    flushing = false;
  }
}
