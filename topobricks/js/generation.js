const worker = new Worker(new URL('./generation-worker.js', import.meta.url), { type: 'module' });
const requests = new Map(); let nextId = 0;

function canvasFrom(bitmap) {
  const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
  const context = canvas.getContext('bitmaprenderer');
  if (context) context.transferFromImageBitmap(bitmap);
  else { canvas.getContext('2d').drawImage(bitmap, 0, 0); bitmap.close(); }
  return canvas;
}
worker.onmessage = ({ data }) => {
  const request = requests.get(data.id); if (!request) return;
  requests.delete(data.id);
  if (data.error) request.reject(new Error(data.error));
  else request.resolve(data.type === 'brick' ? { ...data.result, layers: data.result.layers.map(canvasFrom), outlines: (data.result.outlines || []).map(canvasFrom) } : data.result);
};
worker.onerror = event => { requests.forEach(({ reject }) => reject(event.error || new Error(event.message))); requests.clear(); };

export async function generate(type, image, colorImage, options, inventory) {
  const [source, color] = await Promise.all([createImageBitmap(image), colorImage && createImageBitmap(colorImage)]);
  const id = nextId++;
  return new Promise((resolve, reject) => {
    requests.set(id, { resolve, reject });
    worker.postMessage({ id, type, source, color, options, inventory }, color ? [source, color] : [source]);
  });
}
