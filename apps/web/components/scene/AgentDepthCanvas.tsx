"use client";

import type { AgentDomain } from "@signet/contracts";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

import { DOMAIN_META, STATUS_ACCENT, type SceneStatus } from "@/lib/domains";
import { cn } from "@/lib/utils";

interface AgentDepthCanvasProps {
  domain: AgentDomain;
  status: SceneStatus;
  className?: string;
}

/**
 * GetLayers AI-inspired layered depth scene: a looping isometric ring,
 * a receding depth tunnel and a reactive particle grid, rendered with
 * Three.js (WebGL). Client-only; load via next/dynamic with ssr:false.
 *
 * - Emissive colour follows live RunStatus (calm cyan idle/done,
 *   pulsing indigo running, amber lock ring awaiting approval,
 *   crimson pulse failed); the secondary ring carries the active
 *   specialist's accent.
 * - Pointer-driven camera tilt, DPR capped at 2, animation pauses when
 *   the tab is hidden, prefers-reduced-motion renders a static frame,
 *   and WebGL failure falls back to pure CSS layered rings.
 */
export default function AgentDepthCanvas({
  domain,
  status,
  className,
}: AgentDepthCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const stateRef = useRef({ domain, status });
  useEffect(() => {
    stateRef.current = { domain, status };
  }, [domain, status]);
  const [fallback] = useState<boolean>(() => {
    try {
      const canvas = document.createElement("canvas");
      return !(
        canvas.getContext("webgl2") ?? canvas.getContext("webgl")
      );
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount || fallback) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x05070d, 0.055);
    const camera = new THREE.PerspectiveCamera(46, 1, 0.1, 100);
    camera.position.set(0, 2.6, 10.5);
    camera.lookAt(0, 0, 0);

    const root = new THREE.Group();
    scene.add(root);

    // Isometric hero ring + specialist accent ring.
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(STATUS_ACCENT.idle),
      transparent: true,
      opacity: 0.9,
    });
    const heroRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.35, 0.035, 16, 160),
      ringMaterial,
    );
    heroRing.rotation.x = Math.PI / 2.6;
    root.add(heroRing);

    const accentMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color(DOMAIN_META[domain].accent),
      transparent: true,
      opacity: 0.75,
    });
    const accentRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.75, 0.022, 16, 140),
      accentMaterial,
    );
    accentRing.rotation.x = Math.PI / 2.6;
    accentRing.position.y = 0.34;
    root.add(accentRing);

    // Depth tunnel: receding rings behind the hero ring.
    const tunnelMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#6366f1"),
      transparent: true,
      opacity: 0.4,
    });
    const tunnel = new THREE.Group();
    for (let i = 0; i < 9; i += 1) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.9 - i * 0.16, 0.012, 8, 110),
        tunnelMaterial,
      );
      ring.rotation.x = Math.PI / 2.6;
      ring.position.set(0, -i * 0.16, -1.4 - i * 0.95);
      tunnel.add(ring);
    }
    root.add(tunnel);

    // Reactive particle grid floor.
    const gridSize = 30;
    const positions = new Float32Array(gridSize * gridSize * 3);
    let cursor = 0;
    for (let x = 0; x < gridSize; x += 1) {
      for (let z = 0; z < gridSize; z += 1) {
        positions[cursor] = (x - gridSize / 2) * 0.42;
        positions[cursor + 1] = -2.1;
        positions[cursor + 2] = (z - gridSize / 2) * 0.42;
        cursor += 3;
      }
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute(
      "position",
      new THREE.BufferAttribute(positions, 3),
    );
    const particleMaterial = new THREE.PointsMaterial({
      color: new THREE.Color("#22d3ee"),
      size: 0.045,
      transparent: true,
      opacity: 0.65,
    });
    const particles = new THREE.Points(particleGeometry, particleMaterial);
    root.add(particles);

    // Orbiting node spheres: supervisor core + 8 specialists.
    const nodeMaterial = new THREE.MeshBasicMaterial({
      color: new THREE.Color("#e6edf7"),
      transparent: true,
      opacity: 0.95,
    });
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.14, 24, 24), nodeMaterial);
    core.position.y = 0.15;
    root.add(core);
    const orbiters: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i += 1) {
      const node = new THREE.Mesh(
        new THREE.SphereGeometry(0.055, 16, 16),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color("#818cf8"),
          transparent: true,
          opacity: 0.9,
        }),
      );
      orbiters.push(node);
      root.add(node);
    }

    const resize = () => {
      const { clientWidth, clientHeight } = mount;
      if (clientWidth === 0 || clientHeight === 0) return;
      renderer.setSize(clientWidth, clientHeight);
      camera.aspect = clientWidth / clientHeight;
      camera.updateProjectionMatrix();
    };
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);

    let pointerX = 0;
    let pointerY = 0;
    const onPointerMove = (event: PointerEvent) => {
      const rect = mount.getBoundingClientRect();
      pointerX = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      pointerY = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    mount.addEventListener("pointermove", onPointerMove);

    const targetColor = new THREE.Color();
    const targetAccent = new THREE.Color();
    const clock = new THREE.Clock();
    let raf = 0;
    let running = true;

    const renderFrame = () => {
      const elapsed = clock.getElapsedTime();
      const { domain: activeDomain, status: activeStatus } = stateRef.current;
      targetColor.set(STATUS_ACCENT[activeStatus]);
      targetAccent.set(DOMAIN_META[activeDomain].accent);
      ringMaterial.color.lerp(targetColor, 0.06);
      particleMaterial.color.lerp(targetColor, 0.04);
      accentMaterial.color.lerp(targetAccent, 0.06);

      const pulseSpeed =
        activeStatus === "running"
          ? 3.2
          : activeStatus === "failed"
            ? 4.4
            : activeStatus === "awaiting_approval"
              ? 1.4
              : 0.9;
      const pulse = 1 + Math.sin(elapsed * pulseSpeed) * 0.035;
      heroRing.scale.setScalar(pulse);
      heroRing.rotation.z = elapsed * 0.12;
      accentRing.rotation.z = -elapsed * 0.18;
      tunnel.rotation.z = elapsed * 0.03;
      tunnel.position.z = Math.sin(elapsed * 0.4) * 0.25;

      orbiters.forEach((node, index) => {
        const angle = elapsed * 0.35 + (index / orbiters.length) * Math.PI * 2;
        node.position.set(
          Math.cos(angle) * 2.35,
          0.15 + Math.sin(angle) * 0.85,
          Math.sin(angle) * 1.15,
        );
      });

      const positionAttribute = particleGeometry.getAttribute(
        "position",
      ) as THREE.BufferAttribute;
      for (let i = 0; i < positionAttribute.count; i += 1) {
        const x = positionAttribute.getX(i);
        const z = positionAttribute.getZ(i);
        positionAttribute.setY(
          i,
          -2.1 + Math.sin(x * 0.9 + elapsed * 1.4) * Math.cos(z * 0.8 + elapsed) * 0.14,
        );
      }
      positionAttribute.needsUpdate = true;

      root.rotation.y += (pointerX * 0.22 - root.rotation.y) * 0.045;
      root.rotation.x += (pointerY * 0.12 - root.rotation.x) * 0.045;
      camera.position.z = 10.5 + Math.sin(elapsed * 0.3) * 0.35;
      renderer.render(scene, camera);
    };

    const loop = () => {
      if (!running) return;
      renderFrame();
      raf = window.requestAnimationFrame(loop);
    };

    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        window.cancelAnimationFrame(raf);
      } else if (!reducedMotion) {
        running = true;
        clock.getDelta();
        loop();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    if (reducedMotion) {
      renderFrame();
    } else {
      loop();
    }

    return () => {
      running = false;
      window.cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onVisibility);
      mount.removeEventListener("pointermove", onPointerMove);
      resizeObserver.disconnect();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
          object.geometry.dispose();
          const material = object.material as THREE.Material;
          material.dispose();
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
    // Scene is built once; domain/status flow through stateRef.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (fallback) {
    return (
      <div
        aria-hidden="true"
        className={cn("relative overflow-hidden", className)}
        data-scene-fallback="css"
      >
        {[0, 1, 2, 3].map((layer) => (
          <div
            key={layer}
            className={cn(
              "css-scene-ring left-1/2 top-1/2",
              layer === 0 && "animate-ring-pulse",
            )}
            style={{
              width: `${340 - layer * 64}px`,
              height: `${340 - layer * 64}px`,
              marginLeft: `${-(340 - layer * 64) / 2}px`,
              marginTop: `${-(340 - layer * 64) / 2 - layer * 14}px`,
              borderColor: `${STATUS_ACCENT[status]}${layer === 0 ? "cc" : "55"}`,
            }}
          />
        ))}
        <div className="telemetry-grid absolute inset-0" />
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      aria-hidden="true"
      data-scene="webgl"
      className={cn("relative [&>canvas]:block [&>canvas]:h-full [&>canvas]:w-full", className)}
    />
  );
}
