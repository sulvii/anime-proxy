const HEADER = "#EXTM3U";
const KEY_LENGTH = 32;
const CACHE_TTL_MS = 5 * 60 * 1000;
const decoder = new TextDecoder();

let cache: { payload: string; key: Promise<Uint8Array> } | undefined;
let expiry: ReturnType<typeof setTimeout> | undefined;

// Drops the cached entry after a period with no use.
const scheduleExpiry = (): void => {
  clearTimeout(expiry);
  expiry = setTimeout(() => (cache = undefined), CACHE_TTL_MS);
};

const base64ToBytes = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
};

const loadKey = async (payload: string): Promise<Uint8Array> => {
  const { instance } = await WebAssembly.instantiate(base64ToBytes(payload), {});
  const { _c, memory } = instance.exports as {
    _c: () => number;
    memory: WebAssembly.Memory;
  };
  const offset = _c(); // call first: it may grow memory and replace the buffer
  return new Uint8Array(memory.buffer).slice(offset, offset + KEY_LENGTH);
};

const getKey = (payload: string): Promise<Uint8Array> => {
  scheduleExpiry();
  if (cache?.payload === payload) return cache.key;

  const key = loadKey(payload).catch((error) => {
    if (cache?.key === key) cache = undefined; // don't cache failures
    throw error;
  });
  cache = { payload, key };
  return key;
};

export const decryptFlixcloudM3U8Playlist = async (
  wasmPayload: string,
  response: string,
): Promise<string> => {
  if (response.startsWith(HEADER)) return response; // already plain text

  const key = await getKey(wasmPayload);
  const data = base64ToBytes(response.trim());
  for (let i = 0; i < data.length; i++) data[i] ^= key[i % key.length];

  const text = decoder.decode(data);
  return text.startsWith(HEADER) ? text : response;
};