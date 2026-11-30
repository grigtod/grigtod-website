import { pieceSize } from './inventory.js';
import { elementIdFor } from './bom.js';

const rgb = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16));
const oklab = color => {
  const [red, green, blue] = color.map(value => { value /= 255; return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; });
  const l = Math.cbrt(.4122214708 * red + .5363325363 * green + .0514459929 * blue), m = Math.cbrt(.2119034982 * red + .6806995451 * green + .1073969566 * blue), s = Math.cbrt(.0883024619 * red + .2817188376 * green + .6299787005 * blue);
  return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s];
};
const distance = (a, b) => { const first = oklab(a), second = oklab(b); return (first[0] - second[0]) ** 2 + (first[1] - second[1]) ** 2 + (first[2] - second[2]) ** 2; };
function pixels(image, width, height) { const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d', { willReadFrequently: true }); context.drawImage(image, 0, 0, width, height); return context.getImageData(0, 0, width, height).data; }

async function splitHeightMap(image, { count, cutoff, curve }) {
  const source = pixels(image, image.width, image.height);
  return Promise.all(Array.from({ length: count }, async (_, layer) => {
    const data = new ImageData(new Uint8ClampedArray(source), image.width, image.height), threshold = Math.ceil(layer * 256 / count), shade = count === 1 ? 255 : Math.round(layer * 255 / (count - 1));
    for (let index = 0; index < data.data.length; index += 4) {
      const raw = (source[index] + source[index + 1] + source[index + 2]) / 765, height = raw < cutoff ? -1 : Math.pow((raw - cutoff) / (1 - cutoff), curve) * 256;
      if (height < threshold) data.data[index + 3] = 0; else data.data[index] = data.data[index + 1] = data.data[index + 2] = shade;
    }
    const canvas = new OffscreenCanvas(image.width, image.height); canvas.getContext('2d').putImageData(data, 0, 0);
    return canvas.convertToBlob({ type: 'image/png' });
  }));
}

function buildBrick(image, colorImage, settings, inventory) {
  const { count, cutoff, curve, gridWidth: width, gridHeight: height, colorMode, palette } = settings, studSize = Math.max(4, Math.floor(1680 / Math.max(width, height)));
  const source = pixels(image, width, height), colors = colorImage && pixels(colorImage, width, height);
  const drawBrick = (context, color, column, row, brickWidth, brickHeight) => {
    const x = column * studSize, y = row * studSize, width = brickWidth * studSize, height = brickHeight * studSize;
    context.fillStyle = color; context.fillRect(x, y, width, height);
  };
  const levels = Array.from({ length: width * height }, (_, index) => { const raw = (source[index * 4] + source[index * 4 + 1] + source[index * 4 + 2]) / 765; return raw < cutoff ? -1 : Math.min(count - 1, Math.floor(Math.pow((raw - cutoff) / (1 - cutoff), curve) * count)); });
  const stock = inventory.map(piece => ({ ...piece, left: Number(piece.count), size: pieceSize(piece.type) })).filter(piece => piece.left > 0).sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
  const output = [], bricks = []; let missing = 0;
  for (let layer = 0; layer < count; layer++) {
    const used = new Uint8Array(width * height), canvas = new OffscreenCanvas(width * studSize, height * studSize), context = canvas.getContext('2d'), target = (row, column) => levels[row * width + column] >= layer;
    const desired = (row, column) => colorMode === 'texture' && colors ? [colors[(row * width + column) * 4], colors[(row * width + column) * 4 + 1], colors[(row * width + column) * 4 + 2]] : rgb(palette[Math.round(layer * (palette.length - 1) / Math.max(1, count - 1))]);
    for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
      const index = row * width + column; if (!target(row, column) || used[index]) continue;
      const wanted = desired(row, column); let placed, bestArea = -1, bestColor = Infinity;
      for (const piece of stock) {
        const area = piece.size[0] * piece.size[1]; if (placed && area < bestArea) break; if (!piece.left) continue;
        for (const [w, h] of piece.size[0] === piece.size[1] ? [piece.size] : [piece.size, piece.size.slice().reverse()]) {
          let fits = column + w <= width && row + h <= height;
          for (let y = 0; y < h && fits; y++) for (let x = 0; x < w; x++) {
            const sample = ((row + y) * width + column + x) * 4, base = index * 4, difference = colorMode === 'texture' && colors && (colors[sample] - colors[base]) ** 2 + (colors[sample + 1] - colors[base + 1]) ** 2 + (colors[sample + 2] - colors[base + 2]) ** 2;
            if (!target(row + y, column + x) || used[(row + y) * width + column + x] || colorMode === 'texture' && colors && difference > 30 ** 2) { fits = false; break; }
          }
          const colorDistance = distance(rgb(piece.color), wanted);
          if (fits && (colorDistance < bestColor || colorDistance === bestColor && area > bestArea)) { placed = { piece, w, h }; bestArea = area; bestColor = colorDistance; }
        }
      }
      if (!placed) continue;
      const { piece, w, h } = placed; piece.left--;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) used[(row + y) * width + column + x] = 1;
      drawBrick(context, piece.color, column, row, w, h);
      bricks.push({ column, row, width: w, height: h, layer, type: piece.type, color: piece.color, elementId: piece.elementId || elementIdFor(piece.type, piece.color) });
    }
    for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
      const index = row * width + column; if (!target(row, column) || used[index]) continue;
      used[index] = 1; missing++; drawBrick(context, '#ff3fa4', column, row, 1, 1);
      bricks.push({ column, row, width: 1, height: 1, layer, type: 'Missing 1x1', color: '#ff3fa4', missing: true });
    }
    output.push(canvas.transferToImageBitmap());
  }
  return { layers: output, bricks, width, height, missing, remaining: stock };
}
self.onmessage = async ({ data }) => {
  const { id, type, source, color, options, inventory } = data;
  try {
    const result = type === 'split' ? await splitHeightMap(source, options) : buildBrick(source, color, options, inventory);
    source.close(); color?.close(); self.postMessage({ id, type, result }, type === 'brick' ? result.layers : []);
  } catch (error) { self.postMessage({ id, type, error: error.message }); }
};
