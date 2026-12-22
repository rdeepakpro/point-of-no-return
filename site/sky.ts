/** A slow, grainy sky. The gradient is drawn small and stretched; the grain is one still tile laid over the whole card. */
const shader = `precision highp float;
uniform vec2 size; uniform float time;
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float cloud(vec2 p){ return noise(p)*.62+noise(p*2.1+7.3)*.28+noise(p*4.3+3.1)*.1; }
vec3 band(vec3 a,vec3 b,float lo,float hi,float t){ return mix(a,b,smoothstep(lo,hi,t)); }
void main(){
  vec2 uv=gl_FragCoord.xy/size, p=vec2(uv.x*min(size.x/size.y,1.9),uv.y);
  vec2 bend=vec2(cloud(p*1.1+vec2(time*.05,0.)),cloud(p*1.1+vec2(4.,time*.04)));
  float h=uv.y+(cloud(p*vec2(.9,1.5)+bend*1.5+vec2(time*.03,-time*.02))-.5)*.75+(uv.x-.5)*-.1;
  vec3 c=vec3(.933,.965,1.);
  c=band(c,vec3(.82,.915,.996),.08,.4,h);
  c=band(c,vec3(.60,.815,.99),.32,.62,h);
  c=band(c,vec3(.27,.6,.99),.52,.82,h);
  c=band(c,vec3(.06,.42,.97),.74,1.02,h);
  gl_FragColor=vec4(c,1.);
}`;

export function sky(canvas: HTMLCanvasElement, still: boolean) {
  const gl = canvas.getContext('webgl', { antialias: false, depth: false, powerPreference: 'low-power' });
  const program = gl?.createProgram();
  if (!gl || !program) return;
  const sources: [number, string][] = [[gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'], [gl.FRAGMENT_SHADER, shader]];
  for (const [kind, source] of sources) {
    const part = gl.createShader(kind);
    if (!part) return;
    gl.shaderSource(part, source);
    gl.compileShader(part);
    gl.attachShader(program, part);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
  const size = gl.getUniformLocation(program, 'size'), time = gl.getUniformLocation(program, 'time');
  const draw = () => {
    const w = 420, h = Math.max(1, Math.round(w * canvas.clientHeight / Math.max(1, canvas.clientWidth)));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.uniform2f(size, w, h);
    gl.uniform1f(time, still ? 20 : 20 + performance.now() / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  draw();
  new ResizeObserver(draw).observe(canvas);
  // It drifts too slowly for anyone to need more than twelve frames a second.
  if (!still) setInterval(() => { if (!document.hidden) draw(); }, 83);
}

export function grain(target: HTMLElement) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = 256;
  const g = tile.getContext('2d');
  if (!g) return;
  const image = g.createImageData(256, 256);
  for (let i = 0; i < image.data.length; i += 4) {
    const v = Math.random() + Math.random() - 1;
    image.data[i] = image.data[i + 1] = image.data[i + 2] = v > 0 ? 255 : 0;
    image.data[i + 3] = Math.abs(v) * 24;
  }
  g.putImageData(image, 0, 0);
  target.style.backgroundImage = `url(${tile.toDataURL()})`;
}
