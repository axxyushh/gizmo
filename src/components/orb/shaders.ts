export const coreVertex = `
uniform float time, level, wobble;
varying vec3 vNormal; varying vec3 vView; varying vec3 vPos;
void main(){
  vec3 p = position;
  float n = sin(p.x*3.1 + time*2.3) * sin(p.y*2.7 - time*1.7) * sin(p.z*3.4 + time*1.9);
  p += normal * n * (wobble + level*.16);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vNormal = normalize(normalMatrix * normal);
  vView = -mv.xyz;
  vPos = p;
  gl_Position = projectionMatrix * mv;
}`;

export const coreFragment = `
uniform float time, level, glow; uniform vec3 colorA, colorB;
varying vec3 vNormal; varying vec3 vView; varying vec3 vPos;
void main(){
  float facing = max(dot(normalize(vNormal), normalize(vView)), 0.);
  float rim = pow(1. - facing, 2.2);
  float flow = .5 + .5*sin(vPos.y*3.2 + sin(vPos.x*2.4 + time*1.4)*1.6 + time);
  float veil = pow(.5 + .5*sin(vPos.z*4. - vPos.x*3. + time*1.8), 3.);
  vec3 body = mix(colorA, colorB, flow) * (.14 + veil*.3 + level*.35) * glow;
  vec3 lit = vec3(.6,.75,1.) * pow(max(dot(normalize(vNormal), normalize(vec3(-.5,.65,.6))), 0.), 14.) * .45;
  vec3 color = vec3(.015,.02,.05) + body + mix(colorB, colorA, flow)*rim*(.75 + glow*.6) + lit;
  gl_FragColor = vec4(color, .96);
}`;

export const shellFragment = `
uniform float glow, level; uniform vec3 colorA, colorB;
varying vec3 vNormal; varying vec3 vView; varying vec3 vPos;
void main(){
  float facing = max(dot(normalize(vNormal), normalize(vView)), 0.);
  float halo = pow(1. - facing, 3.) * smoothstep(0., .28, facing);
  gl_FragColor = vec4(mix(colorA, colorB, vPos.x*.5+.5), halo * (glow + level) * 1.6);
}`;

export const particleVertex = `
uniform float time, level;
attribute float seed;
varying float vSeed;
void main(){
  vec3 p = position * (1. + sin(time*1.3 + seed*30.)*.035 + level*.16*seed);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vSeed = seed;
  gl_PointSize = (1.2 + seed*2.4 + level*2.) * (6. / -mv.z);
  gl_Position = projectionMatrix * mv;
}`;

export const particleFragment = `
uniform float glow; uniform vec3 colorA, colorB;
varying float vSeed;
void main(){
  float d = length(gl_PointCoord - .5);
  float a = smoothstep(.5, .05, d) * (.2 + vSeed*.55) * glow;
  gl_FragColor = vec4(mix(colorA, colorB, vSeed), a);
}`;

export const discVertex = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`;

export const discFragment = `
uniform sampler2D map; uniform float opacity, clarity, level; uniform vec3 colorA, colorB;
varying vec2 vUv;
void main(){
  float d = distance(vUv, vec2(.5)) * 2.;
  vec3 c = texture2D(map, vUv).rgb;
  vec3 tint = mix(colorA, colorB, vUv.y);
  // Blend mode keeps the face part of the orb; expanded mode shows it clearly.
  c = mix(c * .78 + tint * .2, c, clarity);
  c += tint * smoothstep(.55, 1., d) * (.55 - clarity*.3 + level*.3);
  float edge = 1. - smoothstep(mix(.55, .84, clarity), 1., d);
  gl_FragColor = vec4(c, edge * opacity * mix(.82, 1., clarity));
}`;
