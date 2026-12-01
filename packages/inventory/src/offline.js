let store;
function db() {
  return (store ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("dentax-offline", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("queue");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  }));
}
async function read(key) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction("queue").objectStore("queue").get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
async function write(key, value) {
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction("queue", "readwrite");
    tx.objectStore("queue").put(value, key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
async function keyFor(user) {
  let key = await read("key:" + user);
  if (!key) {
    key = await crypto.subtle.generateKey(
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
    await write("key:" + user, key);
  }
  return key;
}
export async function queued(user) {
  const data = await read(user);
  if (!data) return [];
  const decoded = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: data.iv },
    await keyFor(user),
    data.bytes,
  );
  return JSON.parse(new TextDecoder().decode(decoded));
}
export async function saveQueue(user, entries) {
  const iv = crypto.getRandomValues(new Uint8Array(12)),
    key = await keyFor(user),
    bytes = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      key,
      new TextEncoder().encode(JSON.stringify(entries)),
    );
  await write(user, { iv, bytes });
}
export function serial(user, fn) {
  return navigator.locks.request("dentax-offline:" + user, fn);
}
