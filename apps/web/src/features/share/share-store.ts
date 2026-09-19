/* IndexedDB bridge for files received through the Web Share Target.
 * The service worker stashes shared files here before redirecting to /share,
 * so they survive the login redirect when the user is signed out.
 */

export type PendingShare = {
  id: string;
  name: string;
  type: string;
  blob: Blob;
  title: string;
  text: string;
  url: string;
  receivedAt: string;
};

const DB_NAME = "wordkeep-share";
const STORE = "pending";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE)) {
        request.result.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function takePendingShares(): Promise<PendingShare[]> {
  const db = await openDb();
  try {
    const items: PendingShare[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result as PendingShare[]);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return items;
  } finally {
    db.close();
  }
}
