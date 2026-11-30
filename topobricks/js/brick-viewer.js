const vertexShader = `
attribute vec3 position; attribute vec2 uv; attribute vec3 color; attribute vec3 studCenter; attribute vec3 studColor; attribute float studShade; uniform float angleX, angleY, aspect, zoom, panX, panY, instanced, studRadius, studHeight; varying vec2 textureUv; varying vec3 surfaceColor; varying vec3 viewPosition;
void main() {
  vec3 p = instanced > .5 ? studCenter + vec3(position.x * studRadius, position.y * studHeight, position.z * studRadius) : position;
  p = vec3(cos(angleY)*p.x + sin(angleY)*p.z, p.y, -sin(angleY)*p.x + cos(angleY)*p.z);
  p = vec3(p.x, cos(angleX)*p.y - sin(angleX)*p.z, sin(angleX)*p.y + cos(angleX)*p.z - 3.4);
  float near = .1, far = 20.0;
  float depth = (far + near) / (near - far) * p.z + 2.0 * far * near / (near - far);
  gl_Position = vec4(p.x * 1.6 * zoom / aspect + panX, p.y * 1.6 * zoom + panY, depth, -p.z); textureUv = uv; surfaceColor = instanced > .5 ? studColor * studShade : color; viewPosition = p;
}`;
const fragmentShader = `precision mediump float; uniform sampler2D image; uniform float textured; varying vec2 textureUv; varying vec3 surfaceColor; void main() { vec4 pixel = textured > .5 ? texture2D(image, textureUv) : vec4(surfaceColor, 1.0); if (pixel.a < .05) discard; gl_FragColor = pixel; }`;
const compile = (gl, type, source) => { const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader); return shader; };
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
function cylinder(segments = 10) {
  const vertices = [], point = (x, y, z, shade) => vertices.push(x, y, z, shade);
  for (let index = 0; index < segments; index++) {
    const angle = index / segments * Math.PI * 2, next = (index + 1) / segments * Math.PI * 2;
    const x = Math.cos(angle), z = Math.sin(angle), nextX = Math.cos(next), nextZ = Math.sin(next);
    const shade = .78 + .1 * Math.cos((angle + next) / 2) - .08 * Math.sin((angle + next) / 2);
    point(x, 0, z, shade); point(x, 1, z, shade); point(nextX, 1, nextZ, shade); point(x, 0, z, shade); point(nextX, 1, nextZ, shade); point(nextX, 0, nextZ, shade);
    point(0, 1, 0, 1); point(x, 1, z, 1); point(nextX, 1, nextZ, 1);
  }
  return new Float32Array(vertices);
}

export function createBrickViewer(canvas, resetButton) {
  const gl = canvas.getContext('webgl');
  if (!gl) return { update: () => {}, draw: () => {}, setOutlines: () => {}, setStep: () => {} };
  const program = gl.createProgram(); gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexShader)); gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentShader)); gl.linkProgram(program); gl.useProgram(program);
  const position = gl.getAttribLocation(program, 'position'), uv = gl.getAttribLocation(program, 'uv'), color = gl.getAttribLocation(program, 'color'), studCenter = gl.getAttribLocation(program, 'studCenter'), studColor = gl.getAttribLocation(program, 'studColor'), studShade = gl.getAttribLocation(program, 'studShade');
  const angleX = gl.getUniformLocation(program, 'angleX'), angleY = gl.getUniformLocation(program, 'angleY'), aspect = gl.getUniformLocation(program, 'aspect'), zoomLocation = gl.getUniformLocation(program, 'zoom'), panX = gl.getUniformLocation(program, 'panX'), panY = gl.getUniformLocation(program, 'panY');
  const textured = gl.getUniformLocation(program, 'textured'), imageTexture = gl.getUniformLocation(program, 'image'), instanced = gl.getUniformLocation(program, 'instanced'), studRadiusLocation = gl.getUniformLocation(program, 'studRadius'), studHeightLocation = gl.getUniformLocation(program, 'studHeight');
  const buffer = gl.createBuffer(), studBuffer = gl.createBuffer(), cylinderBuffer = gl.createBuffer(), cylinderVertices = cylinder(), instancing = gl.getExtension('ANGLE_instanced_arrays');
  const startX = 1.13, startY = 0, startZoom = 1;
  let textures = [], topVertices = 0, sideVertices = 0, studCount = 0, studRadius = 0, studHeight = 0, visibleSteps = 0, sideByStep = [], studsByStep = [], x = startX, y = startY, zoom = startZoom, offsetX = 0, offsetY = 0, dragging, panning, previous;
  gl.bindBuffer(gl.ARRAY_BUFFER, cylinderBuffer); gl.bufferData(gl.ARRAY_BUFFER, cylinderVertices, gl.STATIC_DRAW);
  function updateResetButton() { if (resetButton) resetButton.hidden = x === startX && y === startY && zoom === startZoom && !offsetX && !offsetY; }
  function reset() { x = startX; y = startY; zoom = startZoom; offsetX = 0; offsetY = 0; updateResetButton(); draw(); }
  function draw() {
    const width = canvas.clientWidth * devicePixelRatio, height = canvas.clientHeight * devicePixelRatio;
    if (!width || !height) return; if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    const day = document.documentElement.dataset.theme === 'day'; gl.viewport(0, 0, width, height); gl.clearColor(day ? .9 : .04, day ? .93 : .07, day ? .96 : .1, 1); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform1f(angleX, x); gl.uniform1f(angleY, y); gl.uniform1f(aspect, width / height); gl.uniform1f(zoomLocation, zoom); gl.uniform1f(panX, offsetX); gl.uniform1f(panY, offsetY); gl.uniform1f(instanced, 0); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.disableVertexAttribArray(studCenter); gl.disableVertexAttribArray(studColor); gl.disableVertexAttribArray(studShade);
    gl.enableVertexAttribArray(position); gl.enableVertexAttribArray(uv); gl.enableVertexAttribArray(color); gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 32, 0); gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, 32, 12); gl.vertexAttribPointer(color, 3, gl.FLOAT, false, 32, 20);
    gl.uniform1f(textured, 0); gl.drawArrays(gl.TRIANGLES, topVertices, sideByStep[visibleSteps - 1] || 0);
    gl.uniform1f(textured, 1); textures.slice(0, visibleSteps).forEach((texture, layer) => { gl.bindTexture(gl.TEXTURE_2D, texture); gl.drawArrays(gl.TRIANGLES, layer * 6, 6); });
    if (instancing && studCount) {
      gl.uniform1f(textured, 0); gl.uniform1f(instanced, 1); gl.uniform1f(studRadiusLocation, studRadius); gl.uniform1f(studHeightLocation, studHeight);
      gl.bindBuffer(gl.ARRAY_BUFFER, cylinderBuffer); gl.vertexAttribPointer(position, 3, gl.FLOAT, false, 16, 0); gl.enableVertexAttribArray(studShade); gl.vertexAttribPointer(studShade, 1, gl.FLOAT, false, 16, 12); gl.disableVertexAttribArray(uv); gl.disableVertexAttribArray(color);
      gl.bindBuffer(gl.ARRAY_BUFFER, studBuffer); gl.enableVertexAttribArray(studCenter); gl.enableVertexAttribArray(studColor); gl.vertexAttribPointer(studCenter, 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(studColor, 3, gl.FLOAT, false, 24, 12);
      instancing.vertexAttribDivisorANGLE(studCenter, 1); instancing.vertexAttribDivisorANGLE(studColor, 1); instancing.drawArraysInstancedANGLE(gl.TRIANGLES, 0, cylinderVertices.length / 4, studsByStep[visibleSteps - 1] || 0); instancing.vertexAttribDivisorANGLE(studCenter, 0); instancing.vertexAttribDivisorANGLE(studColor, 0);
    }
  }
  canvas.addEventListener('pointerdown', event => { dragging = true; panning = event.button === 2 || event.shiftKey; previous = event; canvas.setPointerCapture(event.pointerId); });
  canvas.addEventListener('pointermove', event => { if (dragging) { const horizontal = event.clientX - previous.clientX, vertical = event.clientY - previous.clientY; if (panning) { offsetX += horizontal / canvas.clientWidth * 2; offsetY -= vertical / canvas.clientHeight * 2; } else { x += vertical * .01; y += horizontal * .01; } previous = event; updateResetButton(); draw(); } });
  canvas.addEventListener('pointerup', () => { dragging = false; panning = false; });
  canvas.addEventListener('contextmenu', event => event.preventDefault());
  canvas.addEventListener('wheel', event => { event.preventDefault(); zoom = Math.max(.35, Math.min(8, zoom - event.deltaY * .001)); updateResetButton(); draw(); }, { passive: false });
  resetButton?.addEventListener('click', reset);
  return {
    update({ layers, bricks, width, height, outlines = false }) {
      const uploadTexture = layer => {
        const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer); return texture;
      };
      const bricksByLayer = Array.from({ length: layers.length }, () => []); bricks.forEach(brick => bricksByLayer[brick.layer]?.push(brick));
      textures.forEach(texture => gl.deleteTexture(texture)); textures = layers.map((layer, index) => {
        if (!outlines) return uploadTexture(layer);
        const shaded = document.createElement('canvas'), context = shaded.getContext('2d'), studSize = layer.width / width, line = Math.max(.5, studSize / 14);
        shaded.width = layer.width; shaded.height = layer.height; context.drawImage(layer, 0, 0); context.strokeStyle = '#000000a8'; context.lineWidth = line;
        bricksByLayer[index].forEach(brick => context.strokeRect(brick.column * studSize + line / 2, brick.row * studSize + line / 2, brick.width * studSize - line, brick.height * studSize - line));
        return uploadTexture(shaded);
      });
      const ratio = width / height, brickHeight = 1.2 * Math.min(2 / width, 2 / height), offset = (layers.length - 1) * brickHeight / 2, data = [], studs = [], sides = Array(layers.length).fill(0), studCounts = Array(layers.length).fill(0), vertex = (point, uv, color) => data.push(...point, ...uv, ...color), face = (a, b, c, d, color) => { vertex(a, [0, 0], color); vertex(b, [0, 0], color); vertex(c, [0, 0], color); vertex(a, [0, 0], color); vertex(c, [0, 0], color); vertex(d, [0, 0], color); };
      layers.forEach((_, layer) => { const top = layer * brickHeight - offset, left = -ratio, right = ratio, front = -1, back = 1, blank = [0, 0, 0]; data.push(left, top, front, 0, 0, ...blank, right, top, front, 1, 0, ...blank, right, top, back, 1, 1, ...blank, left, top, front, 0, 0, ...blank, right, top, back, 1, 1, ...blank, left, top, back, 0, 1, ...blank); });
      topVertices = layers.length * 6;
      studRadius = 2 / height * .28; studHeight = brickHeight * .35;
      bricks.forEach(brick => {
        const top = brick.layer * brickHeight - offset, bottom = top - brickHeight, left = brick.column / width * 2 * ratio - ratio, right = (brick.column + brick.width) / width * 2 * ratio - ratio, front = brick.row / height * 2 - 1, back = (brick.row + brick.height) / height * 2 - 1, base = rgb(brick.color);
        face([left, top, front], [right, top, front], [right, bottom, front], [left, bottom, front], base.map(value => value * (outlines ? .42 : .7))); face([right, top, front], [right, top, back], [right, bottom, back], [right, bottom, front], base.map(value => value * (outlines ? .65 : 1))); face([left, top, back], [left, top, front], [left, bottom, front], [left, bottom, back], base.map(value => value * (outlines ? .52 : .8))); face([right, top, back], [left, top, back], [left, bottom, back], [right, bottom, back], base.map(value => value * (outlines ? .35 : .6)));
        sides[brick.layer] += 24;
        for (let row = 0; row < brick.height; row++) for (let column = 0; column < brick.width; column++) studs.push((brick.column + column + .5) / width * 2 * ratio - ratio, top, (brick.row + row + .5) / height * 2 - 1, ...base);
        studCounts[brick.layer] += brick.width * brick.height;
      });
      const cumulative = values => { let total = 0; return values.map(value => total += value); };
      sideVertices = data.length / 8 - topVertices; sideByStep = cumulative(sides); studsByStep = cumulative(studCounts); visibleSteps = layers.length;
      studCount = studs.length / 6;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, studBuffer); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(studs), gl.STATIC_DRAW); draw();
    }, setOutlines: () => {}, setStep: step => { visibleSteps = Math.max(1, Math.min(textures.length, step)); draw(); }, draw
  };
}
