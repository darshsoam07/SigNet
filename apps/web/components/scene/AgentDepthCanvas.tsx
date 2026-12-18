"use client";

import * as React from "react";
import type { AgentDomain } from "@signet/contracts";
import * as THREE from "three";
import { Canvas, useFrame } from "@react-three/fiber";

import { DOMAIN_META, STATUS_ACCENT, type SceneStatus } from "@/lib/domains";

const NODE_COUNT = 380;

const CORE_VERTEX_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vPos;
  uniform float uTime;
  uniform float uPulse;

  void main() {
    vPos = position;
    float wave = sin(position.y * 4.5 - uTime * 2.4) * 0.045 * (1.0 + uPulse * 2.5);
    vec3 displaced = position + normal * wave;
    vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const CORE_FRAGMENT_SHADER = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vPos;
  uniform float uTime;
  uniform float uPulse;
  uniform vec3 uAccent;

  void main() {
    vec3 viewDir = normalize(vViewPosition);
    float fresnel = pow(1.0 - max(dot(vNormal, viewDir), 0.0), 2.5);
    float scan = 0.5 + 0.5 * sin(vPos.y * 16.0 - uTime * 3.2);
    vec3 slateBase = vec3(0.03, 0.08, 0.16);
    vec3 color = mix(slateBase, uAccent, fresnel * (0.8 + uPulse * 0.65) + scan * 0.12);
    float alpha = clamp(0.18 + fresnel * 0.62 + uPulse * 0.28, 0.0, 0.92);
    gl_FragColor = vec4(color, alpha);
  }
`;

const subscribeNoop = () => () => undefined;

function detectWebGLSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") || canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

const INITIAL_SHADER_UNIFORMS = {
  uTime: { value: 0 },
  uPulse: { value: 0 },
  uAccent: { value: new THREE.Color("#22d3ee") },
};

function OrbitalCore({
  domain,
  accentHex,
  cursorVelocityRef,
}: {
  domain: AgentDomain;
  accentHex: string;
  cursorVelocityRef: React.MutableRefObject<{ x: number; y: number; speed: number }>;
}) {
  const groupRef = React.useRef<THREE.Group>(null);
  const instancedRef = React.useRef<THREE.InstancedMesh>(null);
  const materialRef = React.useRef<THREE.ShaderMaterial>(null);
  const pulseRef = React.useRef(0);
  const targetColor = React.useMemo(() => new THREE.Color(accentHex), [accentHex]);

  React.useEffect(() => {
    pulseRef.current = 1;
  }, [domain]);

  const nodeData = React.useMemo(() => {
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    return Array.from({ length: NODE_COUNT }, (_, i) => {
      const y = 1 - (i / (NODE_COUNT - 1)) * 2;
      const radiusAtY = Math.sqrt(1 - y * y);
      const theta = goldenAngle * i;
      const radius = 2.15 + (i % 5) * 0.08;
      return {
        basePos: new THREE.Vector3(
          Math.cos(theta) * radiusAtY * radius,
          y * radius,
          Math.sin(theta) * radiusAtY * radius,
        ),
        phase: (i * 0.37) % (Math.PI * 2),
        scale: i % 11 === 0 ? 1.75 : 0.85,
      };
    });
  }, []);

  const dummy = React.useMemo(() => new THREE.Object3D(), []);
  const colorTmp = React.useMemo(() => new THREE.Color(), []);
  const cyanColor = React.useMemo(() => new THREE.Color("#22d3ee"), []);

  useFrame((state, delta) => {
    const t = state.clock.elapsedTime;
    pulseRef.current = Math.max(0, pulseRef.current - delta * 1.45);
    const shaderMat = materialRef.current;
    if (shaderMat?.uniforms) {
      if (shaderMat.uniforms.uTime) shaderMat.uniforms.uTime.value = t;
      if (shaderMat.uniforms.uPulse) {
        shaderMat.uniforms.uPulse.value = pulseRef.current;
      }
      if (shaderMat.uniforms.uAccent?.value instanceof THREE.Color) {
        shaderMat.uniforms.uAccent.value.lerp(targetColor, 0.08);
      }
    }

    const vel = cursorVelocityRef.current;
    vel.speed *= 0.92;

    if (groupRef.current) {
      const spinBoost =
        1 + Math.min(vel.speed * 0.012, 2.2) + pulseRef.current * 1.5;
      groupRef.current.rotation.y += delta * 0.18 * spinBoost;
      groupRef.current.rotation.x = THREE.MathUtils.lerp(
        groupRef.current.rotation.x,
        vel.y * 0.28,
        0.05,
      );
      groupRef.current.rotation.z = THREE.MathUtils.lerp(
        groupRef.current.rotation.z,
        -vel.x * 0.18,
        0.05,
      );
    }

    if (instancedRef.current) {
      const expand = 1 + pulseRef.current * 0.14;
      for (let i = 0; i < NODE_COUNT; i++) {
        const node = nodeData[i];
        if (!node) continue;
        const breathe = 1 + Math.sin(t * 1.8 + node.phase) * 0.04;
        dummy.position.copy(node.basePos).multiplyScalar(expand * breathe);
        dummy.scale.setScalar(node.scale * (1 + pulseRef.current * 0.45));
        dummy.updateMatrix();
        instancedRef.current.setMatrixAt(i, dummy.matrix);

        const mixAmt = Math.min(
          1,
          0.35 + Math.sin(t * 2 + node.phase) * 0.25 + pulseRef.current * 0.45,
        );
        colorTmp.copy(cyanColor).lerp(targetColor, mixAmt);
        instancedRef.current.setColorAt(i, colorTmp);
      }
      instancedRef.current.instanceMatrix.needsUpdate = true;
      if (instancedRef.current.instanceColor) {
        instancedRef.current.instanceColor.needsUpdate = true;
      }
    }
  });

  return (
    <group ref={groupRef}>
      <mesh>
        <icosahedronGeometry args={[1.55, 5]} />
        <shaderMaterial
          ref={materialRef}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          uniforms={INITIAL_SHADER_UNIFORMS}
          vertexShader={CORE_VERTEX_SHADER}
          fragmentShader={CORE_FRAGMENT_SHADER}
        />
      </mesh>
      <mesh rotation={[Math.PI / 2.2, 0.2, 0]}>
        <torusGeometry args={[2.55, 0.012, 16, 128]} />
        <meshBasicMaterial color={accentHex} transparent opacity={0.38} />
      </mesh>
      <instancedMesh ref={instancedRef} args={[undefined, undefined, NODE_COUNT]}>
        <sphereGeometry args={[0.026, 8, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </instancedMesh>
    </group>
  );
}

export interface AgentDepthCanvasProps {
  domain: AgentDomain;
  status?: SceneStatus;
  className?: string;
}

export function AgentDepthCanvas({
  domain,
  status = "idle",
  className = "",
}: AgentDepthCanvasProps) {
  const canRenderWebGL = React.useSyncExternalStore(
    subscribeNoop,
    detectWebGLSnapshot,
    () => false,
  );
  const cursorVelocityRef = React.useRef({ x: 0, y: 0, speed: 0 });
  const lastPointerRef = React.useRef({ x: 0, y: 0 });

  React.useEffect(() => {
    if (!canRenderWebGL) return;
    const onPointerMove = (event: PointerEvent) => {
      const nx = (event.clientX / window.innerWidth) * 2 - 1;
      const ny = (event.clientY / window.innerHeight) * 2 - 1;
      const dx = event.clientX - lastPointerRef.current.x;
      const dy = event.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: event.clientX, y: event.clientY };
      cursorVelocityRef.current.x = nx;
      cursorVelocityRef.current.y = ny;
      cursorVelocityRef.current.speed = Math.min(Math.hypot(dx, dy), 180);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", onPointerMove);
  }, [canRenderWebGL]);

  const accentHex =
    status === "awaiting_approval" || status === "failed"
      ? STATUS_ACCENT[status]
      : DOMAIN_META[domain].accent;

  return (
    <div
      aria-hidden="true"
      className={[
        "pointer-events-none absolute inset-0 overflow-hidden",
        className,
      ].join(" ")}
    >
      {canRenderWebGL ? (
        <Canvas
          dpr={[1, 1.75]}
          camera={{ position: [0, 0, 6.2], fov: 44 }}
          gl={{ alpha: true, antialias: true, powerPreference: "high-performance" }}
        >
          <OrbitalCore
            domain={domain}
            accentHex={accentHex}
            cursorVelocityRef={cursorVelocityRef}
          />
        </Canvas>
      ) : (
        <div
          className="h-full w-full"
          style={{
            background: `radial-gradient(circle at 35% 45%, ${accentHex}2a, transparent 58%)`,
          }}
        />
      )}
    </div>
  );
}
