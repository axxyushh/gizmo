import { FILTERS, type FilterId } from "@/types";
import { computeCrop, faceBox, smooth, toOutput, type Crop, type Point } from "./crop";

const SIZE = 640;

const QUAD_VS = `attribute vec2 p; varying vec2 v;
void main(){ v = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`;

const QUAD_FS = `precision mediump float;
varying vec2 v;
uniform sampler2D tex;
uniform vec4 crop;      // cx, cy, w, h
uniform float mode, prevMode, blend, time;
uniform vec3 face;      // centre.xy, radius (output space); radius 0 = none

vec2 src(vec2 o){ return vec2(crop.x + (.5-o.x)*crop.z, crop.y + (o.y-.5)*crop.w); }
vec3 cam(vec2 o){ return texture2D(tex, src(o)).rgb; }
float luma(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }

float edge(vec2 o){
  float e = 2./640.;
  float x = luma(cam(o+vec2(e,0.))) - luma(cam(o-vec2(e,0.)));
  float y = luma(cam(o+vec2(0.,e))) - luma(cam(o-vec2(0.,e)));
  return clamp(length(vec2(x,y))*4., 0., 1.);
}

vec3 effect(float m, vec2 o){
  vec3 c = cam(o);
  float l = luma(c);
  float halo = face.z > 0. ? smoothstep(face.z*1.5, face.z*.6, distance(o, face.xy)) : .5;
  if (m < .5) return c;
  if (m < 1.5) { // neon
    vec3 tint = mix(vec3(.15,.45,1.), vec3(.6,.3,1.), o.y);
    return c*.28 + tint*edge(o)*1.4;
  }
  if (m < 2.5) { // hologram
    float scan = .78 + .22*sin(o.y*420. - time*9.);
    float band = smoothstep(.04, 0., abs(o.y - fract(time*.18)));
    vec3 h = vec3(.08,.75,.95) * (pow(l,.9)*1.15 + edge(o)*.8) * scan;
    return h + vec3(.2,.5,.6)*band + (hash(o*time)-.5)*.06;
  }
  if (m < 3.5) { // cyberpunk
    float s = .006;
    vec3 shifted = vec3(cam(o+vec2(s,0.)).r, c.g, cam(o-vec2(s,0.)).b);
    vec3 tone = mix(vec3(.02,.10,.35), vec3(1.,.25,.75), smoothstep(.1,.75,l));
    tone = mix(tone, vec3(.35,1.,1.), smoothstep(.65,1.,l));
    return mix(shifted, tone, .7);
  }
  if (m < 4.5) { // monochrome
    float g = smoothstep(.04,.96,l) + (hash(o + fract(time))-.5)*.07;
    float vig = smoothstep(.85,.3, distance(o, vec2(.5)));
    return vec3(g) * mix(.55,1.,vig);
  }
  if (m < 5.5) { // digital
    vec2 cell = floor(o*96.)/96. + .5/96.;
    vec3 q = floor(cam(cell)*5. + .5)/5.;
    vec2 f = fract(o*96.);
    float grid = step(.12,f.x)*step(.12,f.y);
    return q * vec3(.75,.95,1.1) * (.55 + .45*grid);
  }
  // ambient
  float r = .012;
  vec3 soft = (cam(o+vec2(r,r))+cam(o-vec2(r,r))+cam(o+vec2(r,-r))+cam(o+vec2(-r,r)))*.25;
  vec3 glow = mix(vec3(.2,.45,1.), vec3(.65,.3,1.), .5+.5*sin(time*.6 + o.x*3.));
  vec3 lit = 1. - (1.-c)*(1.-soft*.35);
  return lit*(.75 + .25*halo) + glow*(1.-halo)*.35;
}

void main(){
  vec3 c = effect(mode, v);
  if (blend < 1.) c = mix(effect(prevMode, v), c, blend);
  gl_FragColor = vec4(c, 1.);
}`;

const LINE_VS = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.,1.); }`;
const LINE_FS = `precision mediump float; uniform vec4 color; void main(){ gl_FragColor = color; }`;

export interface Connection { start: number; end: number }
export interface Meshes { contours: Connection[]; tesselation: Connection[] }

/** GPU filter pass plus landmark-aligned line overlays, rendered into its own canvas. */
export class FilterRenderer {
  readonly canvas = document.createElement("canvas");
  private gl: WebGLRenderingContext;
  private quad: WebGLProgram;
  private lines: WebGLProgram;
  private quadBuffer: WebGLBuffer;
  private lineBuffer: WebGLBuffer;
  private texture: WebGLTexture;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private crop: Crop | null = null;
  private filter = 0;
  private previous = 0;
  private changedAt = 0;

  constructor() {
    this.canvas.width = this.canvas.height = SIZE;
    const gl = this.canvas.getContext("webgl", { antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error("WebGL is unavailable, so camera filters cannot run.");
    this.gl = gl;
    this.quad = this.program(QUAD_VS, QUAD_FS);
    this.lines = this.program(LINE_VS, LINE_FS);
    this.quadBuffer = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.lineBuffer = gl.createBuffer()!;
    this.texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    for (const [k, v] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    for (const name of ["crop", "mode", "prevMode", "blend", "time", "face"]) this.uniforms[name] = gl.getUniformLocation(this.quad, name);
    this.uniforms.color = gl.getUniformLocation(this.lines, "color");
  }

  private program(vs: string, fs: string) {
    const gl = this.gl;
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Shader error: ${gl.getShaderInfoLog(shader)}`);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error("Shader link error.");
    return program;
  }

  render(video: HTMLVideoElement, filter: FilterId, landmarks: Point[] | null, meshes: Meshes | null, now: number) {
    const gl = this.gl;
    const width = video.videoWidth, height = video.videoHeight;
    if (!width || !height || gl.isContextLost()) return;

    const next = FILTERS.indexOf(filter);
    if (next !== this.filter) {
      this.previous = this.filter;
      this.filter = next;
      this.changedAt = now;
    }
    const target = computeCrop(width, height, landmarks ? faceBox(landmarks) : null);
    this.crop = this.crop ? smooth(this.crop, target, 0.12) : target;
    const crop = this.crop;

    let face: [number, number, number] = [0.5, 0.5, 0];
    if (landmarks) {
      const box = faceBox(landmarks);
      const centre = toOutput({ x: box.cx, y: box.cy }, crop);
      face = [centre.x, centre.y, (box.size / crop.h) * 0.6];
    }

    gl.viewport(0, 0, SIZE, SIZE);
    gl.disable(gl.BLEND);
    gl.useProgram(this.quad);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video);
    gl.uniform4f(this.uniforms.crop!, crop.cx, crop.cy, crop.w, crop.h);
    gl.uniform1f(this.uniforms.mode!, this.filter);
    gl.uniform1f(this.uniforms.prevMode!, this.previous);
    gl.uniform1f(this.uniforms.blend!, Math.min(1, (now - this.changedAt) / 350));
    gl.uniform1f(this.uniforms.time!, (now / 1000) % 1000);
    gl.uniform3f(this.uniforms.face!, ...face);
    this.attribute(this.quad, this.quadBuffer);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (!landmarks || !meshes) return;
    if (filter === "neon") this.drawMesh(meshes.contours, landmarks, [0.35, 0.65, 1, 0.95]);
    else if (filter === "hologram") this.drawMesh(meshes.tesselation, landmarks, [0.2, 0.9, 1, 0.22]);
    else if (filter === "cyberpunk") this.drawMesh(meshes.contours, landmarks, [1, 0.3, 0.8, 0.35]);
    else if (filter === "digital") this.drawMesh(meshes.tesselation, landmarks, [0.4, 0.7, 1, 0.12]);
  }

  private attribute(program: WebGLProgram, buffer: WebGLBuffer) {
    const gl = this.gl;
    const location = gl.getAttribLocation(program, "p");
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 2, gl.FLOAT, false, 0, 0);
  }

  private drawMesh(connections: Connection[], landmarks: Point[], color: [number, number, number, number]) {
    const gl = this.gl;
    const data = new Float32Array(connections.length * 4);
    let n = 0;
    for (const { start, end } of connections) {
      for (const i of [start, end]) {
        const p = toOutput(landmarks[i] ?? { x: 0, y: 0 }, this.crop!);
        data[n++] = p.x * 2 - 1;
        data[n++] = 1 - p.y * 2;
      }
    }
    gl.useProgram(this.lines);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.uniform4f(this.uniforms.color!, ...color);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.lineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.attribute(this.lines, this.lineBuffer);
    gl.drawArrays(gl.LINES, 0, n / 2);
  }

  dispose() {
    const gl = this.gl;
    gl.deleteTexture(this.texture);
    gl.deleteBuffer(this.quadBuffer);
    gl.deleteBuffer(this.lineBuffer);
    gl.deleteProgram(this.quad);
    gl.deleteProgram(this.lines);
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
