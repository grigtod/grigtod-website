import './vendor.js';
import { splitHeightMap } from './splitter.js';
import { addUploadHandlers } from './upload.js';
import { createViewer } from './viewer.js';
import { buildBrick } from './brick.js';
import { createBrickViewer } from './brick-viewer.js';
import { brickColors } from './brick-colors.js';
import { downloadCsv, downloadLdr, partsByLevel } from './bom.js';

const byId = id => document.getElementById(id);
const sourceImage = byId('source-image'), colorTexture = byId('color-image'), layerCount = byId('layer-count'), status = byId('status');
const themeToggle = byId('theme-toggle');
const setTheme = theme => { document.documentElement.dataset.theme = theme; themeToggle.checked = theme === 'night'; themeToggle.setAttribute('aria-label', `Night mode ${themeToggle.checked ? 'on' : 'off'}`); };
setTheme(matchMedia('(prefers-color-scheme: light)').matches ? 'day' : 'night');
themeToggle.addEventListener('change', () => { setTheme(themeToggle.checked ? 'night' : 'day'); viewer.draw(); brickViewer.draw(); });
let sourceUrl, colorUrl, sourceBlob, colorBlob, colorImage, inventory = [], layerBlobs = [];
let heightUsesNasa = false, colorUsesNasa = false;
const terrainPalette = ['#0055bf', '#607d62', '#237841', '#184632', '#bbd800', '#e4cd9e', '#f2cd37', '#fe8a18', '#582a12', '#6c6e68', '#a0a5a9', '#f4f4f4'];
let levelParts = [], brickCacheKey, brickResult, brickBuild, renderedBrickLayout, renderedBrickModel, brickOutlines = false, brickStep = 1, layoutFullscreen, loadedPreset = false, presetDirty = false, presetSnapshot, palette = terrainPalette.slice(0, 8), hiddenPalette = [];
const viewer = createViewer(byId('mesh'), byId('reset-mesh'));
const brickViewer = createBrickViewer(byId('brick-3d'), byId('reset-bricks'));
const inventoryMode = 'all';
document.querySelector(`input[name="inventory-mode"][value="${inventoryMode}"]`).checked = true;
const settings = () => ({ count: Number(layerCount.value), cutoff: Number(byId('cutoff').value) / 100, curve: Number(byId('curve').value), vertical: Number(byId('vertical-scale').value), detail: Number(byId('mesh-detail').value), gridWidth: Number(byId('grid-width').value), gridHeight: Number(byId('grid-height').value), colorMode: byId('color-mode').value, palette });
const loading = byId('loading'); let loadingCount = 0, loadingTimer;
const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve));
async function withLoading(work) {
  loadingCount++; clearTimeout(loadingTimer); loading.hidden = false; await nextFrame(); loading.classList.add('visible'); await nextFrame();
  try { return await work(); } finally {
    if (--loadingCount) return;
    loading.classList.remove('visible'); loadingTimer = setTimeout(() => { if (!loadingCount) loading.hidden = true; }, 200);
  }
}

function updateControlValues() {
  byId('layer-count-value').value = layerCount.value; byId('cutoff-value').value = `${byId('cutoff').value}%`;
  byId('curve-value').value = Number(byId('curve').value).toFixed(2); byId('vertical-scale-value').value = `${Number(byId('vertical-scale').value).toFixed(2)}x`;
  byId('mesh-detail-value').value = byId('mesh-detail').value;
  document.querySelectorAll('[data-grid-output="width"]').forEach(output => output.value = byId('grid-width').value);
  document.querySelectorAll('[data-grid-output="height"]').forEach(output => output.value = byId('grid-height').value);
}
function syncGrid(changed) {
  const minimum = 8, maximumWidth = 320, maximumHeight = 320;
  const snap = (value, maximum) => Math.max(minimum, Math.min(maximum, Math.round(value / 4) * 4));
  const ratio = sourceImage.naturalHeight / sourceImage.naturalWidth || 1;
  let width, height;
  if (changed.dataset.grid === 'width') {
    width = snap(Math.max(minimum, minimum / ratio, Math.min(maximumWidth, maximumHeight / ratio, Number(changed.value))), maximumWidth);
    height = snap(width * ratio, maximumHeight);
  } else {
    height = snap(Math.max(minimum, minimum * ratio, Math.min(maximumHeight, maximumWidth * ratio, Number(changed.value))), maximumHeight);
    width = snap(height / ratio, maximumWidth);
  }
  document.querySelectorAll('[data-grid="width"]').forEach(control => control.value = width);
  document.querySelectorAll('[data-grid="height"]').forEach(control => control.value = height);
}
function setSourceState(ready) {
  document.querySelectorAll('[role="tab"]').forEach(tab => tab.disabled = !ready && !['source-section', 'load-section'].includes(tab.dataset.tab));
  ['layer-count', 'cutoff', 'curve'].forEach(id => byId(id).disabled = !ready);
  const colorDrop = byId('color-drop');
  byId('color-input').disabled = !ready;
  byId('use-height-as-color').disabled = !ready;
  if (!ready) byId('height-as-color').hidden = true;
  colorDrop.classList.toggle('disabled', !ready);
  colorDrop.setAttribute('aria-disabled', String(!ready));
}
function updatePaletteVisibility() { document.querySelectorAll('.palette-panel').forEach(panel => panel.hidden = byId('color-mode').value === 'texture'); }
function updateColorModeOptions() {
  document.querySelectorAll('[data-color-mode] option[value="texture"]').forEach(option => { option.disabled = !colorImage; });
  if (!colorImage) document.querySelectorAll('[data-color-mode]').forEach(control => { if (control.value === 'texture') control.value = 'height'; });
  updatePaletteVisibility();
}
const brickIsCurrent = () => sourceImage.naturalWidth && brickResult && brickCacheKey === JSON.stringify([settings(), inventory, sourceUrl, colorUrl]);
function invalidateBrick() { brickCacheKey = undefined; brickResult = undefined; renderedBrickLayout = undefined; renderedBrickModel = undefined; }
function showTab(id) {
  document.querySelectorAll('.tab-panel').forEach(panel => panel.hidden = panel.id !== id); document.querySelectorAll('[role="tab"]').forEach(tab => tab.setAttribute('aria-selected', tab.dataset.tab === id));
  if (id === 'mesh-section') viewer.draw();
  const render = id === 'brick-section' ? renderBrickLayout : id === 'brick-3d-section' ? renderBrickModel : id === 'parts-section' ? renderParts : undefined;
  if (render) (brickIsCurrent() && (id === 'parts-section' || id === 'brick-section' && renderedBrickLayout === brickResult || id === 'brick-3d-section' && renderedBrickModel === brickResult) ? render : () => withLoading(render))();
}
function restorePresetSnapshot() {
  if (!presetSnapshot) return;
  inventory = JSON.parse(JSON.stringify(presetSnapshot.inventory)); document.querySelector(`input[name="inventory-mode"][value="${presetSnapshot.inventoryMode}"]`).checked = true; byId('inventory-form').hidden = presetSnapshot.inventoryMode !== 'real'; applyPresetSettings(presetSnapshot.settings); renderInventory(); invalidateBrick();
  if (sourceImage.naturalWidth) withLoading(async () => { await renderLayers(); if (brickVisible()) await renderBrick(); });
}
function warnPresetChanged() {
  if (!loadedPreset || presetDirty) return true;
  if (confirm('You are editing a loaded preset. Press OK to continue, or Cancel to revert to the saved configuration.')) { presetDirty = true; return true; }
  restorePresetSnapshot(); return false;
}
function renderPalette() {
  const available = new Set(inventory.filter(piece => Number(piece.count) > 0).map(piece => piece.color));
  const names = new Map(brickColors.map(([name, color]) => [color, name]));
  inventory.filter(piece => Number(piece.count) > 0).forEach(piece => names.set(piece.color, piece.name || (piece.preset && names.get(piece.color)) || piece.color));
  document.querySelectorAll('[data-palette-editor]').forEach(editor => editor.replaceChildren(...palette.map((value, index) => {
    if (!names.has(value)) names.set(value, value);
    const level = document.createElement('div'), menu = document.createElement('details'), summary = document.createElement('summary'), options = document.createElement('div');
    level.className = 'palette-level'; menu.className = 'palette-select'; options.className = 'palette-options';
    const selected = document.createElement('span'); selected.className = 'palette-swatch'; selected.style.background = value;
    summary.append(selected, names.get(value));
    Array.from(names, ([color, name]) => {
      const option = document.createElement('button'), swatch = document.createElement('span');
      option.type = 'button'; option.className = 'palette-option'; option.disabled = !available.has(color);
      swatch.className = 'palette-swatch'; swatch.style.background = color; option.append(swatch, name);
      option.onclick = () => { if (!warnPresetChanged()) return; palette[index] = color; invalidateBrick(); renderPalette(); if (brickVisible()) withLoading(() => renderBrick()); };
      options.append(option);
    });
    menu.append(summary, options); level.append(`Level ${index + 1}`, menu); return level;
  })));
}
function resizePalette(size) {
  if (size < palette.length) hiddenPalette = palette.slice(size).concat(hiddenPalette);
  palette = palette.slice(0, size);
  while (palette.length < size) palette.push(hiddenPalette.shift() || terrainPalette[palette.length] || palette.at(-1));
  renderPalette();
}
async function showSource(blob) { sourceBlob = blob; URL.revokeObjectURL(sourceUrl); sourceUrl = URL.createObjectURL(blob); sourceImage.src = sourceUrl; if (!sourceImage.complete) await new Promise((resolve, reject) => { sourceImage.addEventListener('load', resolve, { once: true }); sourceImage.addEventListener('error', reject, { once: true }); }); byId('height-preview').hidden = false; byId('drop-zone').hidden = true; byId('earth-example-action').hidden = true; byId('height-as-color').hidden = false; }
async function showColor(blob) { colorBlob = blob; URL.revokeObjectURL(colorUrl); colorUrl = URL.createObjectURL(blob); colorTexture.src = colorUrl; await colorTexture.decode(); colorImage = colorTexture; updateColorModeOptions(); byId('color-preview').hidden = false; byId('color-drop').hidden = true; byId('height-as-color').hidden = true; }
function clearColor() { colorBlob = undefined; URL.revokeObjectURL(colorUrl); colorUrl = undefined; colorTexture.removeAttribute('src'); colorImage = undefined; colorUsesNasa = false; updateColorModeOptions(); byId('color-input').value = ''; byId('color-preview').hidden = true; byId('color-drop').hidden = false; byId('height-as-color').hidden = false; }
async function loadEarthExample() {
  const button = byId('load-earth-example');
  button.disabled = true;
  try {
    await withLoading(async () => {
      const [heightResponse, colorResponse] = await Promise.all([fetch('assets/samples/topo.jpg'), fetch('assets/samples/colour.jpg')]);
      if (!heightResponse.ok || !colorResponse.ok) throw new Error();
      loadedPreset = false; presetDirty = false; heightUsesNasa = colorUsesNasa = true;
      await showSource(await heightResponse.blob()); await showColor(await colorResponse.blob());
      syncGrid(byId('grid-width')); setSourceState(true); await renderLayers(); showTab('source-section');
      status.textContent = 'Earth example loaded.';
    });
  } catch { status.textContent = 'Earth example is not available yet.'; } finally { button.disabled = false; }
}
async function loadPresetExample(button, file, name) {
  button.disabled = true;
  try {
    const response = await fetch(`assets/samples/${file}`);
    if (!response.ok) throw new Error();
    await loadPreset(await response.blob());
    status.textContent = `${name} example loaded.`;
    showTab('brick-3d-section');
  } catch { status.textContent = `${name} example is not available yet.`; } finally { button.disabled = false; }
}
const blobData = blob => new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.readAsDataURL(blob); });
const dataBlob = async data => (await fetch(data)).blob();
function applyPresetSettings(config) {
  layerCount.value = config.count; byId('cutoff').value = Math.round(config.cutoff * 100); byId('curve').value = config.curve; byId('vertical-scale').value = config.vertical; byId('mesh-detail').value = config.detail;
  document.querySelectorAll('[data-grid="width"]').forEach(input => input.value = config.gridWidth); document.querySelectorAll('[data-grid="height"]').forEach(input => input.value = config.gridHeight);
  palette = config.palette || palette; hiddenPalette = []; document.querySelectorAll('[data-color-mode]').forEach(input => input.value = config.colorMode); updateControlValues(); updateColorModeOptions();
}
async function loadPreset(file) {
  const preset = JSON.parse(await file.text());
  if (preset.version !== 1 || !preset.height || !preset.settings) throw new Error('This is not a Topo Bricks preset.');
  await withLoading(async () => {
    const height = await dataBlob(preset.height), color = preset.color && await dataBlob(preset.color), mode = ['all', 'basic', 'real'].includes(preset.inventoryMode) ? preset.inventoryMode : 'all';
    inventory = preset.inventory || []; document.querySelector(`input[name="inventory-mode"][value="${mode}"]`).checked = true; byId('inventory-form').hidden = mode !== 'real';
    heightUsesNasa = colorUsesNasa = false; await showSource(height);
    if (color) await showColor(color); else clearColor();
    applyPresetSettings(preset.settings); renderInventory(); setSourceState(true); invalidateBrick(); await renderLayers(); loadedPreset = true; presetDirty = false; presetSnapshot = { settings: JSON.parse(JSON.stringify(preset.settings)), inventory: JSON.parse(JSON.stringify(inventory)), inventoryMode: mode }; showTab('source-section'); status.textContent = 'Preset loaded.';
  });
}
async function savePreset() {
  if (!sourceBlob) { status.textContent = 'Add a height texture before saving a preset.'; return; }
  const preset = { version: 1, settings: settings(), inventory, inventoryMode: document.querySelector('input[name="inventory-mode"]:checked').value, height: await blobData(sourceBlob), color: colorBlob && await blobData(colorBlob) };
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([JSON.stringify(preset)], { type: 'application/json' })); link.download = 'topo-bricks-preset.topobricks'; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

function renderInventory() {
  byId('inventory-list').replaceChildren(...inventory.map((piece, index) => {
    const row = document.createElement('div'); row.className = 'inventory-row';
    row.innerHTML = `<span class="swatch" style="background:${piece.color}"></span><span>${piece.type}</span><span>${piece.preset ? 'Unlimited preset' : `${piece.count} available`}</span><span>${piece.elementId || ''}</span><button type="button">Remove</button>`;
    row.querySelector('button').onclick = () => { if (!warnPresetChanged()) return; inventory.splice(index, 1); renderInventory(); if (brickVisible()) withLoading(renderBrick); };
    return row;
  }));
  renderPalette();
}
async function getBrickResult() {
  if (!sourceImage.naturalWidth) { levelParts = []; brickResult = undefined; brickCacheKey = undefined; return; }
  const key = JSON.stringify([settings(), inventory, sourceUrl, colorUrl]);
  if (key !== brickCacheKey) {
    brickCacheKey = key; brickResult = undefined; brickBuild = buildBrick(sourceImage, colorImage, settings(), inventory);
  }
  if (!brickResult) {
    const result = await brickBuild;
    if (key !== brickCacheKey) return getBrickResult();
    brickResult = result; levelParts = partsByLevel(result.bricks); renderedBrickLayout = undefined; renderedBrickModel = undefined;
  }
  return brickResult;
}
function updateMissingWarnings(result) {
  const missing = Boolean(result?.bricks.some(brick => brick.missing));
  byId('brick-3d-warning').hidden = !missing;
  byId('parts-warning').hidden = !missing;
  return missing;
}
async function renderBrickLayout() {
  const destination = byId('brick-layers'), message = byId('brick-status');
  const result = await getBrickResult();
  if (!result) { updateMissingWarnings(); destination.replaceChildren(); message.classList.remove('inventory-warning'); message.hidden = false; return; }
  const missing = updateMissingWarnings(result);
  if (renderedBrickLayout === result) return;
  const bricksByLayer = result.bricks.reduce((layers, brick) => { (layers[brick.layer] ||= []).push(brick); return layers; }, []);
  destination.replaceChildren(...result.layers.map((layer, index) => {
    const canvas = document.createElement('canvas'), context = canvas.getContext('2d'), studSize = layer.width / result.width, labelHeight = Math.max(24, Math.round(studSize * 4)), line = Math.max(1, Math.ceil(studSize / 12)), bricks = bricksByLayer[index] || [];
    canvas.width = layer.width; canvas.height = layer.height + labelHeight; context.drawImage(layer, 0, labelHeight);
    context.strokeStyle = '#737b84'; context.fillStyle = '#9ca5ae99'; context.lineWidth = 1; context.font = `${Math.max(8, Math.round(studSize * 1.25))}px sans-serif`; context.textAlign = 'center'; context.textBaseline = 'middle'; context.beginPath(); for (let x = 0; x <= layer.width; x += studSize) { context.moveTo(x, labelHeight); context.lineTo(x, canvas.height); } for (let y = labelHeight; y <= canvas.height; y += studSize) { context.moveTo(0, y); context.lineTo(canvas.width, y); } context.stroke(); for (let column = 0, spacing = Math.max(1, Math.ceil(40 / studSize)); column < result.width; column += spacing) context.fillText(column + 1, (column + .5) * studSize, labelHeight / 2);
    context.strokeStyle = '#000'; context.lineWidth = line; context.beginPath(); bricks.forEach(brick => { for (let row = 0; row < brick.height; row++) for (let column = 0; column < brick.width; column++) { const x = (brick.column + column + .5) * studSize, y = labelHeight + (brick.row + row + .5) * studSize, radius = Math.max(line, studSize * .22); context.moveTo(x + radius, y); context.arc(x, y, radius, 0, Math.PI * 2); } }); context.stroke();
    bricks.forEach(brick => context.strokeRect(brick.column * studSize + line / 2, labelHeight + brick.row * studSize + line / 2, brick.width * studSize - line, brick.height * studSize - line));
    const card = document.createElement('article'), title = document.createElement('h3'), download = document.createElement('a');
    card.className = 'layer'; title.textContent = `Step ${index + 1} - ${bricks.length} parts`; download.textContent = 'Download PNG'; download.download = `brick-step-${index + 1}.png`; download.href = canvas.toDataURL('image/png'); card.onclick = event => { if (!event.target.closest('a')) openLayoutFullscreen(canvas, bricks, studSize, labelHeight); }; card.append(title, canvas, download); return card;
  }));
  message.hidden = !missing;
  message.classList.toggle('inventory-warning', missing);
  if (missing) message.textContent = 'Pink bricks - not enough components in the inventory!';
  renderedBrickLayout = result;
}
function drawLayoutFullscreen() {
  if (!layoutFullscreen) return;
  const state = layoutFullscreen, canvas = byId('layout-fullscreen-canvas'), context = canvas.getContext('2d'), width = innerWidth, height = innerHeight, scale = Math.min(width / state.canvas.width, height / state.canvas.height), x = (width - state.canvas.width * scale) / 2, y = (height - state.canvas.height * scale) / 2;
  canvas.width = width; canvas.height = height; context.fillStyle = '#05080d'; context.fillRect(0, 0, width, height); context.imageSmoothingEnabled = false; context.drawImage(state.canvas, x, y, state.canvas.width * scale, state.canvas.height * scale);
  state.scale = scale; state.x = x; state.y = y;
  if (state.brick) { context.strokeStyle = '#78c6ff'; context.lineWidth = 3; context.strokeRect(x + state.brick.column * state.studSize * scale, y + (state.labelHeight + state.brick.row * state.studSize) * scale, state.brick.width * state.studSize * scale, state.brick.height * state.studSize * scale); }
}
function openLayoutFullscreen(canvas, bricks, studSize, labelHeight) { layoutFullscreen = { canvas, bricks, studSize, labelHeight }; byId('layout-fullscreen').hidden = false; drawLayoutFullscreen(); }
function closeLayoutFullscreen() { layoutFullscreen = undefined; byId('layout-fullscreen').hidden = true; }
async function renderBrickModel() {
  const result = await getBrickResult();
  if (!result) { updateMissingWarnings(); return; }
  updateMissingWarnings(result);
  if (renderedBrickModel === result) brickViewer.draw(); else {
    const control = byId('brick-step-control'), slider = byId('brick-step'); brickStep = result.layers.length;
    control.hidden = brickStep < 2; slider.max = brickStep; slider.value = brickStep; byId('brick-step-value').value = brickStep;
    updateBrickViewer(result); renderedBrickModel = result;
  }
}
function updateVisibleParts(result) { const label = byId('brick-visible-parts'); label.value = `Currently visible ${result.bricks.filter(brick => brick.layer < brickStep).length} parts`; label.hidden = false; }
function updateBrickViewer(result) { brickViewer.update({ ...result, outlines: brickOutlines }); brickViewer.setStep(brickStep); updateVisibleParts(result); }
async function renderBrick() {
  if (!byId('brick-section').hidden) await renderBrickLayout();
  else if (!byId('brick-3d-section').hidden) await renderBrickModel();
  else if (!byId('parts-section').hidden) await renderParts();
}
async function renderParts() {
  const destination = byId('parts-list');
  const result = await getBrickResult();
  updateMissingWarnings(result);
  if (!levelParts.length) { destination.textContent = 'Generate a layout to see its required pieces.'; return; }
  destination.replaceChildren(...levelParts.map((parts, index) => {
    const section = document.createElement('details'), title = document.createElement('summary'), button = document.createElement('button'), table = document.createElement('table');
    section.className = 'parts-level';
    title.textContent = `Level ${index + 1}`; button.textContent = 'Download level CSV';
    button.onclick = () => downloadCsv(`brick-level-${index + 1}.csv`, ['level', 'designId', 'color', 'elementId', 'quantity'], parts.map(part => [index + 1, part.designId, part.color, part.elementId, part.quantity]));
    table.innerHTML = '<thead><tr><th>Brick</th><th>Colour</th><th>Design ID</th><th>Element ID</th><th>Qty</th></tr></thead>';
    const body = document.createElement('tbody'); parts.forEach(part => { const row = document.createElement('tr'); row.innerHTML = `<td>${part.type}</td><td><span class="swatch" style="background:${part.color}"></span></td><td>${part.designId}</td><td>${part.elementId || '—'}</td><td>${part.quantity}</td>`; body.append(row); }); table.append(body); section.append(title, button, table); return section;
  }));
}
async function renderLayers() {
  if (!sourceImage.complete || !sourceImage.naturalWidth) return;
  const config = settings(), blobs = await splitHeightMap(sourceImage, config); layerBlobs = blobs; viewer.update(sourceImage, config);
  byId('layers').replaceChildren(...layerBlobs.map((blob, index) => {
    const url = URL.createObjectURL(blob), card = document.createElement('article'); card.className = 'layer';
    card.innerHTML = `<h3>Step ${index + 1} of ${config.count}</h3><img alt="Height step ${index + 1}"><a download="height-step-${index + 1}.png">Download PNG</a>`;
    card.querySelector('img').src = url; card.querySelector('a').href = url; return card;
  }));
  status.textContent = `${config.count} height layers ready.`;
}
async function setImage(blob) { loadedPreset = false; presetDirty = false; return withLoading(async () => { await showSource(blob); syncGrid(byId('grid-width')); setSourceState(true); await renderLayers(); showTab('source-section'); }); }

addUploadHandlers(byId('drop-zone'), byId('file-input'), async blob => { heightUsesNasa = false; await setImage(blob); });
addUploadHandlers(byId('load-section').querySelector('.drop-zone'), byId('preset-input'), async file => { try { await loadPreset(file); } catch (error) { status.textContent = error.message; } finally { byId('preset-input').value = ''; } }, file => file && (file.type === 'application/json' || file.name.endsWith('.topobricks')));
const brickVisible = () => !byId('brick-section').hidden || !byId('brick-3d-section').hidden;
addUploadHandlers(byId('color-drop'), byId('color-input'), async blob => { if (!sourceImage.naturalWidth || !warnPresetChanged()) return; colorUsesNasa = false; await showColor(blob); status.textContent = 'Colour texture loaded.'; if (brickVisible()) await withLoading(() => renderBrick()); });
document.querySelectorAll('input[type="range"]').forEach(input => { if (input.id === 'brick-step') return; input.addEventListener('input', () => { if (input.dataset.grid) syncGrid(input); if (input === layerCount) resizePalette(Number(layerCount.value)); updateControlValues(); }); input.addEventListener('change', async () => { if (!warnPresetChanged()) return; invalidateBrick(); await withLoading(async () => { await renderLayers(); if (brickVisible()) await renderBrick(); }); }); });
document.querySelectorAll('[data-color-mode]').forEach(input => input.addEventListener('change', () => { if (!warnPresetChanged()) return; document.querySelectorAll('[data-color-mode]').forEach(control => control.value = input.value); invalidateBrick(); updatePaletteVisibility(); if (brickVisible()) withLoading(() => renderBrick()); }));
byId('tabs').addEventListener('click', event => { const tab = event.target.closest('[role="tab"]'); if (tab) showTab(tab.dataset.tab); });
byId('save-preset').onclick = savePreset;
byId('toggle-brick-outlines').onchange = event => { brickOutlines = event.currentTarget.checked; if (brickResult) updateBrickViewer(brickResult); };
byId('brick-step').oninput = event => { if (!brickResult) return; brickStep = Number(event.currentTarget.value); byId('brick-step-value').value = brickStep; brickViewer.setStep(brickStep); updateVisibleParts(brickResult); };
byId('layout-fullscreen').onclick = closeLayoutFullscreen;
byId('layout-fullscreen').onmousemove = event => {
  if (!layoutFullscreen) return;
  const state = layoutFullscreen, column = Math.floor((event.clientX - state.x) / state.scale / state.studSize), row = Math.floor(((event.clientY - state.y) / state.scale - state.labelHeight) / state.studSize), brick = state.bricks.find(item => column >= item.column && column < item.column + item.width && row >= item.row && row < item.row + item.height), tooltip = byId('layout-tooltip');
  if (brick !== state.brick) { state.brick = brick; drawLayoutFullscreen(); }
  tooltip.hidden = !brick;
  if (brick) { const name = inventory.find(piece => piece.color === brick.color)?.name || brickColors.find(([, color]) => color === brick.color)?.[0] || brick.color; tooltip.textContent = `${column + 1}, ${row + 1} · ${brick.type} · ${name}`; tooltip.style.left = `${Math.min(event.clientX + 14, innerWidth - 240)}px`; tooltip.style.top = `${Math.min(event.clientY + 14, innerHeight - 36)}px`; }
};
addEventListener('resize', drawLayoutFullscreen);
byId('inventory-form').addEventListener('submit', event => { event.preventDefault(); if (!warnPresetChanged()) return; inventory.push({ type: byId('piece-type').value, color: byId('piece-color').value, name: byId('piece-color-name').value.trim(), count: Number(byId('piece-count').value), elementId: byId('piece-element-id').value.trim() }); const mode = document.querySelector('input[name="inventory-mode"]:checked').value; if (mode !== 'real') setPresetInventory(mode); else { renderInventory(); if (brickVisible()) withLoading(renderBrick); } });
function setPresetInventory(mode) {
  byId('inventory-form').hidden = mode !== 'real';
  inventory = inventory.filter(piece => !piece.preset);
  if (mode !== 'real') {
    const palette = brickColors.map(([name, color]) => ({ name, color }));
    const types = mode === 'basic' ? ['1x1', '1x2', '2x2'] : Array.from(byId('piece-type').options).filter(option => !option.disabled).map(option => option.value);
    types.forEach(type => palette.forEach(({ name, color }) => {
      if (!inventory.some(piece => piece.preset && piece.type === type && piece.color === color)) inventory.push({ type, color, name, count: 1000000, preset: true });
    }));
  }
  renderInventory(); if (brickVisible()) withLoading(renderBrick);
}
document.querySelectorAll('input[name="inventory-mode"]').forEach(input => input.addEventListener('change', () => { if (!warnPresetChanged()) return; setPresetInventory(input.value); }));
byId('download-pab').addEventListener('click', () => {
  const totals = new Map(); levelParts.flat().filter(part => part.elementId).forEach(part => totals.set(part.elementId, (totals.get(part.elementId) || 0) + part.quantity));
  downloadCsv('brick-order.csv', ['elementId', 'quantity'], [...totals].map(([elementId, quantity]) => [elementId, quantity]), true);
});
byId('download-ldr').addEventListener('click', async () => { const result = await getBrickResult(); if (result) downloadLdr(result); });
byId('load-earth-example').addEventListener('click', loadEarthExample);
[['load-australia-example', 'australia.topobricks', 'Australia'], ['load-flag-example', 'flag.topobricks', 'Flag'], ['load-logo-example', 'logo.topobricks', 'Logo'], ['load-maze-example', 'maze.topobricks', 'Maze'], ['load-puppy-example', 'puppy.topobricks', 'Puppy'], ['load-qr-code-example', 'qrCode.topobricks', 'QR Code'], ['load-uk-example', 'uk.topobricks', 'UK']].forEach(([id, file, name]) => byId(id).addEventListener('click', () => loadPresetExample(byId(id), file, name)));
byId('use-height-as-color').addEventListener('click', async () => { if (!sourceBlob || !warnPresetChanged()) return; colorUsesNasa = false; await withLoading(async () => { await showColor(sourceBlob); status.textContent = 'Height texture loaded as the colour texture.'; if (brickVisible()) await renderBrick(); }); });
byId('delete-height').addEventListener('click', async () => { if (!warnPresetChanged()) return; sourceBlob = undefined; sourceImage.removeAttribute('src'); heightUsesNasa = false; layerBlobs = []; clearColor(); byId('height-preview').hidden = true; byId('drop-zone').hidden = false; byId('earth-example-action').hidden = false; setSourceState(false); showTab('source-section'); status.textContent = 'Drop a height map to begin.'; });
byId('delete-color').addEventListener('click', async () => { clearColor(); status.textContent = 'Colour texture removed.'; if (brickVisible()) await withLoading(renderBrick); });

updateControlValues(); renderPalette(); updateColorModeOptions(); setSourceState(false); setPresetInventory(inventoryMode);
