const crcTable = Array.from({ length: 256 }, (_, value) => { for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ value >>> 1 : value >>> 1; return value >>> 0; });
const crc32 = bytes => (bytes.reduce((crc, byte) => (crc >>> 8) ^ crcTable[(crc ^ byte) & 255], 0xffffffff) ^ 0xffffffff) >>> 0;
const uint16 = value => [value & 255, value >>> 8 & 255];
const uint32 = value => [value & 255, value >>> 8 & 255, value >>> 16 & 255, value >>> 24 & 255];

export async function zip(files) {
  const entries = await Promise.all(files.map(async ({ name, blob }) => ({ name: new TextEncoder().encode(name), data: new Uint8Array(await blob.arrayBuffer()) })));
  let offset = 0; const body = [], directory = [];
  entries.forEach(({ name, data }) => { const crc = crc32(data); body.push(new Uint8Array([80, 75, 3, 4, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...uint32(crc), ...uint32(data.length), ...uint32(data.length), ...uint16(name.length), 0, 0]), name, data); directory.push(new Uint8Array([80, 75, 1, 2, 20, 0, 20, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...uint32(crc), ...uint32(data.length), ...uint32(data.length), ...uint16(name.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...uint32(offset)]), name); offset += 30 + name.length + data.length; });
  const directorySize = directory.reduce((size, value) => size + value.length, 0), footer = new Uint8Array([80, 75, 5, 6, 0, 0, 0, 0, ...uint16(entries.length), ...uint16(entries.length), ...uint32(directorySize), ...uint32(offset), 0, 0]);
  return new Blob([...body, ...directory, footer], { type: 'application/zip' });
}
