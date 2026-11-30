const vertexShader = `
attribute vec3 position; attribute float shade; uniform float angleX, angleY, aspect, zoom, panX, panY;
varying float color;
void main() {
  vec3 p = position;
  p = vec3(cos(angleY)*p.x + sin(angleY)*p.z, p.y, -sin(angleY)*p.x + cos(angleY)*p.z);
  p = vec3(p.x, cos(angleX)*p.y - sin(angleX)*p.z, sin(angleX)*p.y + cos(angleX)*p.z - 3.0);
  gl_Position = vec4(p.x * 1.5 * zoom / (-p.z * aspect) + panX, p.y * 1.5 * zoom / -p.z + panY, -p.z / 10.0, 1.0);
  color = shade;
}`;
const fragmentShader = `precision mediump float; varying float color; void main() { gl_FragColor = vec4(vec3(.16 + color * .72), 1.0); }`;

function shader(gl, type, source) {
  const value = gl.createShader(type);
  gl.shaderSource(value, source); gl.compileShader(value);
  return value;
}

function heights(image, { count, cutoff, curve, detail }) {
  const size = Math.min(detail, image.naturalWidth, image.naturalHeight);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(2, Math.round(image.naturalWidth / Math.max(image.naturalWidth, image.naturalHeight) * size));
  canvas.height = Math.max(2, Math.round(image.naturalHeight / Math.max(image.naturalWidth, image.naturalHeight) * size));
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  return { width: canvas.width, height: canvas.height, data: Array.from({ length: canvas.width * canvas.height }, (_, i) => {
    const raw = (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 765;
    return raw < cutoff ? -1 : Math.min(count - 1, Math.floor(Math.pow((raw - cutoff) / (1 - cutoff), curve) * count));
  }) };
}

export function createViewer(canvas, resetButton) {
  const gl = canvas.getContext('webgl');
  if (!gl) return { draw: () => {} };
  const program = gl.createProgram();
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, vertexShader));
  gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, fragmentShader));
  gl.linkProgram(program); gl.useProgram(program);
  const position = gl.getAttribLocation(program, 'position');
  const shade = gl.getAttribLocation(program, 'shade');
  const angleX = gl.getUniformLocation(program, 'angleX');
  const angleY = gl.getUniformLocation(program, 'angleY');
  const aspect = gl.getUniformLocation(program, 'aspect');
  const zoomLocation = gl.getUniformLocation(program, 'zoom');
  const panX = gl.getUniformLocation(program, 'panX'), panY = gl.getUniformLocation(program, 'panY');
  const startX = 1.13, startY = 0, startZoom = 1;
  let x = startX, y = startY, zoom = startZoom, offsetX = 0, offsetY = 0, mesh = [];
  let dragging, panning, previous;

  function updateResetButton() { if (resetButton) resetButton.hidden = x === startX && y === startY && zoom === startZoom && !offsetX && !offsetY; }
  function reset() { x = startX; y = startY; zoom = startZoom; offsetX = 0; offsetY = 0; updateResetButton(); draw(); }

  canvas.addEventListener('pointerdown', event => { dragging = true; panning = event.button === 2 || event.shiftKey; previous = event; canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointermove', event => { if (dragging) { const horizontal = event.clientX - previous.clientX, vertical = event.clientY - previous.clientY; if (panning) { offsetX += horizontal / canvas.clientWidth * 2; offsetY -= vertical / canvas.clientHeight * 2; } else { x += vertical * .01; y += horizontal * .01; } previous = event; updateResetButton(); draw(); } });
  canvas.addEventListener('pointerup', () => { dragging = false; panning = false; });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('wheel', event => { event.preventDefault(); zoom = Math.max(.35, Math.min(8, zoom - event.deltaY * .001)); updateResetButton(); draw(); }, { passive: false });
  resetButton?.addEventListener('click', reset);

  function draw() {
    const width = canvas.clientWidth * devicePixelRatio, height = canvas.clientHeight * devicePixelRatio;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const day = document.documentElement.dataset.theme === 'day'; gl.viewport(0, 0, width, height); gl.clearColor(day ? .9 : .04, day ? .93 : .07, day ? .96 : .1, 1); gl.enable(gl.DEPTH_TEST); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(angleX, x); gl.uniform1f(angleY, y); gl.uniform1f(aspect, width / height); gl.uniform1f(zoomLocation, zoom); gl.uniform1f(panX, offsetX); gl.uniform1f(panY, offsetY);
    gl.enableVertexAttribArray(position); gl.enableVertexAttribArray(shade);
    const buffer = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(mesh), gl.STATIC_DRAW);
    gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(shade, 1, gl.FLOAT, false, 16, 12);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.length / 4); gl.deleteBuffer(buffer);
  }

  return {
    update(image, settings) {
      const { count, vertical } = settings, map = heights(image, settings), ratio = map.width / map.height; mesh = [];
      const level = (row, column) => row < 0 || column < 0 || row >= map.height || column >= map.width ? -1 : map.data[row * map.width + column];
      const quad = (a, b, c, d, shade) => mesh.push(...a, shade, ...b, shade, ...c, shade, ...a, shade, ...c, shade, ...d, shade);
      for (let row = 0; row < map.height; row++) for (let column = 0; column < map.width; column++) {
        const value = level(row, column);
        if (value < 0) continue;
        const shade = value / Math.max(1, count - 1), height = shade * .8 * vertical - .35;
        const x = column / map.width * 2 * ratio - ratio, nextX = (column + 1) / map.width * 2 * ratio - ratio;
        const z = row / map.height * 2 - 1, nextZ = (row + 1) / map.height * 2 - 1;
        const top = [[x, height, z], [nextX, height, z], [nextX, height, nextZ], [x, height, nextZ]];
        quad(...top, shade);
        [[-1, 0, [top[0], top[3]]], [1, 0, [top[2], top[1]]], [0, -1, [top[1], top[0]]], [0, 1, [top[3], top[2]]]].forEach(([dx, dz, edge]) => {
          if (level(row + dz, column + dx) < value) quad(edge[0], edge[1], [edge[1][0], -.35, edge[1][2]], [edge[0][0], -.35, edge[0][2]], shade * .7);
        });
      }
      draw();
    }, draw
  };
}
