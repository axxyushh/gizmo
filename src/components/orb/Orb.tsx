"use client";

/* eslint-disable react-hooks/immutability -- three.js uniforms and materials are mutated every frame by design. */

import { AdaptiveDpr, Billboard, PerformanceMonitor } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { microphone } from "@/lib/audio/mic";
import { player } from "@/lib/audio/player";
import { camera as cameraEngine } from "@/lib/camera/engine";
import { useAssistant } from "@/stores/assistant";
import { useSettings } from "@/stores/settings";
import type { OrbState } from "@/types";
import { coreFragment, coreVertex, discFragment, discVertex, particleFragment, particleVertex, shellFragment } from "./shaders";

const ACCENTS = {
  electric: ["#2f6bff", "#8b5cf6"],
  violet: ["#8b5cf6", "#d06bff"],
  cyan: ["#12c8e8", "#3d7bff"],
} as const;

interface Look { a?: string; b?: string; glow: number; speed: number; swirl: number; breathe: number; wobble: number }

const LOOKS: Record<OrbState, Look> = {
  idle: { glow: 0.55, speed: 0.25, swirl: 0.08, breathe: 0.025, wobble: 0.035 },
  listening: { a: "#22d3ee", b: "#3d7bff", glow: 0.85, speed: 0.6, swirl: 0.2, breathe: 0.01, wobble: 0.04 },
  thinking: { glow: 0.8, speed: 1.5, swirl: 1.5, breathe: 0.015, wobble: 0.06 },
  speaking: { a: "#8b5cf6", b: "#e26bff", glow: 1, speed: 0.9, swirl: 0.35, breathe: 0, wobble: 0.05 },
  searching: { a: "#22d3ee", b: "#38e8b0", glow: 0.9, speed: 1.1, swirl: 2.4, breathe: 0.01, wobble: 0.04 },
  success: { a: "#38e8b0", b: "#22d3ee", glow: 1.1, speed: 0.5, swirl: 0.6, breathe: 0.01, wobble: 0.03 },
  error: { a: "#ff4d6d", b: "#ff9a5c", glow: 0.9, speed: 0.4, swirl: 0.05, breathe: 0.01, wobble: 0.08 },
};

function particleGeometry(count: number) {
  const position = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  // Deterministic golden-angle shell.
  for (let i = 0; i < count; i++) {
    const s = ((i * 0.6180339887) % 1);
    const y = 1 - (2 * (i + 0.5)) / count;
    const r = Math.sqrt(1 - y * y);
    const angle = i * 2.399963;
    const radius = 1.3 + s * 0.55;
    position.set([Math.cos(angle) * r * radius, y * radius, Math.sin(angle) * r * radius], i * 3);
    seed[i] = s;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
  return geometry;
}

function Scene({ reducedMotion }: { reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null);
  const rings = useRef<THREE.Group>(null);
  const scan = useRef<THREE.Mesh>(null);
  const ripple = useRef<THREE.Mesh>(null);
  const disc = useRef<THREE.Mesh>(null);
  const particles = useRef<THREE.Points>(null);
  const texture = useRef<THREE.CanvasTexture | null>(null);
  const motion = useRef({ level: 0, time: 0, spin: 0, camera: 0, expand: 0, successAt: -10, last: "idle" as OrbState });
  const viewport = useThree((s) => s.viewport);

  const geometry = useMemo(() => particleGeometry(1400), []);
  const materials = useMemo(() => {
    const colors = () => ({ colorA: { value: new THREE.Color("#2f6bff") }, colorB: { value: new THREE.Color("#8b5cf6") } });
    const base = { transparent: true, depthWrite: false } as const;
    const shared = { time: { value: 0 }, level: { value: 0 }, glow: { value: 0.5 }, wobble: { value: 0.03 }, ...colors() };
    return {
      uniforms: shared,
      core: new THREE.ShaderMaterial({ uniforms: shared, vertexShader: coreVertex, fragmentShader: coreFragment, ...base }),
      shell: new THREE.ShaderMaterial({ uniforms: shared, vertexShader: coreVertex, fragmentShader: shellFragment, blending: THREE.AdditiveBlending, ...base }),
      particles: new THREE.ShaderMaterial({ uniforms: shared, vertexShader: particleVertex, fragmentShader: particleFragment, blending: THREE.AdditiveBlending, ...base }),
      disc: new THREE.ShaderMaterial({
        uniforms: { map: { value: null }, opacity: { value: 0 }, clarity: { value: 0 }, ...colors(), level: shared.level },
        vertexShader: discVertex, fragmentShader: discFragment, ...base,
      }),
      ring: new THREE.MeshBasicMaterial({ color: "#2f6bff", blending: THREE.AdditiveBlending, ...base, opacity: 0 }),
    };
  }, []);

  useEffect(() => () => {
    geometry.dispose();
    for (const m of [materials.core, materials.shell, materials.particles, materials.disc, materials.ring]) m.dispose();
    texture.current?.dispose();
    texture.current = null;
  }, [geometry, materials]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const m = motion.current;
    const { orbState, cameraOn, cameraExpanded } = useAssistant.getState();
    const { accent, intensity, cameraPresentation } = useSettings.getState();
    const look = LOOKS[orbState];
    const calm = reducedMotion ? 0.25 : intensity;
    const ease = 1 - Math.exp(-dt * 5);

    // Real audio drives the motion: the mic while listening, playback while speaking.
    const raw = orbState === "speaking" ? player.level() * 4.5 : orbState === "listening" ? microphone.level * 7 : 0;
    m.level += (Math.min(1, raw) - m.level) * (1 - Math.exp(-dt * 18));
    m.time += dt * look.speed * Math.max(0.2, calm);
    m.spin += dt * look.swirl * calm;
    m.camera += ((cameraOn ? 1 : 0) - m.camera) * ease;
    m.expand += ((cameraExpanded ? 1 : 0) - m.expand) * ease;
    if (orbState === "success" && m.last !== "success") m.successAt = performance.now() / 1000;
    m.last = orbState;

    const [a, b] = ACCENTS[accent];
    const targetA = new THREE.Color(look.a ?? a), targetB = new THREE.Color(look.b ?? b);
    const u = materials.uniforms;
    u.colorA.value.lerp(targetA, ease);
    u.colorB.value.lerp(targetB, ease);
    u.time.value = m.time;
    u.level.value = m.level * calm;
    u.glow.value += (look.glow - u.glow.value) * ease;
    u.wobble.value += (look.wobble * calm - u.wobble.value) * ease;
    (materials.disc.uniforms.colorA!.value as THREE.Color).copy(u.colorA.value);
    (materials.disc.uniforms.colorB!.value as THREE.Color).copy(u.colorB.value);

    const fit = Math.min(1, viewport.width / 4.4, viewport.height / 4);
    if (group.current) {
      const breathe = 1 + Math.sin(performance.now() / 1000 * 1.3) * look.breathe * calm + m.level * 0.09 * calm;
      group.current.scale.setScalar(fit * breathe * (1 + m.expand * 0.22));
      group.current.position.y = reducedMotion ? 0 : Math.sin(performance.now() / 2400) * 0.04 * calm;
    }
    if (particles.current) {
      particles.current.rotation.y = m.spin;
      particles.current.rotation.x = Math.sin(m.spin * 0.3) * 0.25;
    }

    const source = cameraEngine.canvas;
    if (source && texture.current?.image !== source) {
      texture.current?.dispose();
      texture.current = new THREE.CanvasTexture(source);
      materials.disc.uniforms.map!.value = texture.current;
    }
    if (source && texture.current) texture.current.needsUpdate = true;
    const clarity = Math.max(m.expand, cameraPresentation === "clear" ? 0.65 : 0);
    materials.disc.uniforms.opacity!.value = source ? m.camera : 0;
    materials.disc.uniforms.clarity!.value = clarity;
    if (disc.current) {
      disc.current.visible = m.camera > 0.01 && Boolean(source);
      disc.current.scale.setScalar(0.86 + m.expand * 0.14);
    }

    materials.ring.color.copy(u.colorA.value);
    const listening = orbState === "listening" || orbState === "speaking";
    materials.ring.opacity += ((listening ? 0.22 + m.level * 0.6 : 0) - materials.ring.opacity) * ease;
    rings.current?.children.forEach((ring, i) => {
      const phase = (performance.now() / 1000 * 0.7 + i / 3) % 1;
      ring.scale.setScalar(1.12 + (reducedMotion ? i * 0.12 : phase * (0.45 + m.level * 0.3)));
    });
    if (scan.current) {
      scan.current.visible = orbState === "searching";
      scan.current.rotation.set(Math.PI / 2 + Math.sin(m.time * 2) * 0.6, m.time * 1.7, 0);
    }
    if (ripple.current) {
      const age = performance.now() / 1000 - m.successAt;
      ripple.current.visible = age < 0.9;
      ripple.current.scale.setScalar(1.1 + age * 0.9);
      (ripple.current.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.9 - age) * 0.7;
    }
  });

  return (
    <group ref={group}>
      <mesh material={materials.core} renderOrder={0}>
        <icosahedronGeometry args={[1.02, 24]} />
      </mesh>
      <Billboard>
        <mesh ref={disc} material={materials.disc} renderOrder={1} position={[0, 0, 1.08]} visible={false}>
          <circleGeometry args={[1, 96]} />
        </mesh>
      </Billboard>
      <mesh material={materials.shell} renderOrder={2} scale={1.13}>
        <icosahedronGeometry args={[1.02, 24]} />
      </mesh>
      <points ref={particles} geometry={geometry} material={materials.particles} renderOrder={3} />
      <group ref={rings}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} material={materials.ring}>
            <torusGeometry args={[1, 0.006, 8, 128]} />
          </mesh>
        ))}
      </group>
      <mesh ref={scan} visible={false}>
        <torusGeometry args={[1.42, 0.012, 8, 128, Math.PI * 1.4]} />
        <meshBasicMaterial color="#22d3ee" transparent opacity={0.85} />
      </mesh>
      <mesh ref={ripple} visible={false}>
        <torusGeometry args={[1, 0.01, 8, 128]} />
        <meshBasicMaterial color="#38e8b0" transparent opacity={0} />
      </mesh>
    </group>
  );
}

export default function Orb({ reducedMotion }: { reducedMotion: boolean }) {
  const [dpr, setDpr] = useState(1.75);
  return (
    <Canvas camera={{ position: [0, 0, 5], fov: 45 }} dpr={[1, dpr]} gl={{ antialias: true, alpha: true }} aria-hidden>
      <PerformanceMonitor onDecline={() => setDpr(1)} />
      <AdaptiveDpr />
      <Scene reducedMotion={reducedMotion} />
    </Canvas>
  );
}
