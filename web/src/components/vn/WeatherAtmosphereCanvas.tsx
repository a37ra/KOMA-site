import { useEffect, useRef } from "react";
import type { WeatherParams } from "@/types/koma";

interface WeatherAtmosphereCanvasProps {
  kind: string;
  params?: WeatherParams;
  reduced?: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  rot: number;
  vRot: number;
  depth: number;
}

function hexToRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  if (!hex) return fallback;
  const clean = hex.trim().replace("#", "");
  if (clean.length === 3) {
    const r = Number.parseInt(clean[0] + clean[0], 16);
    const g = Number.parseInt(clean[1] + clean[1], 16);
    const b = Number.parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  if (clean.length === 6) {
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return fallback;
}

/**
 * True 60fps HTML5 Canvas Weather & Atmosphere Renderer for Visual Novels & Hybrid Comics.
 * Uses real container pixel dimensions (ResizeObserver) so particles traverse the full stage
 * seamlessly across Studio preview and Reader viewports.
 */
export function WeatherAtmosphereCanvas({
  kind,
  params,
  reduced = false,
}: WeatherAtmosphereCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const intensity = Math.max(0.15, Math.min(2.5, params?.intensity ?? 1.0));
  const speed = Math.max(0.2, Math.min(3.0, params?.speed ?? 1.0));
  const wind = Math.max(-1.5, Math.min(1.5, params?.wind ?? 0));
  const masterOpacity = Math.max(0.1, Math.min(1.0, params?.opacity ?? 0.85));
  const scaleMult = Math.max(0.4, Math.min(2.5, params?.scale ?? 1.0));
  const tint = params?.tint;

  useEffect(() => {
    if (reduced || !kind || kind === "none") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let rafId = 0;
    let particles: Particle[] = [];
    let lightningFlash = 0;
    let nextLightningAt = performance.now() + 2200 + Math.random() * 3500;
    let lastGrainDraw = 0;

    // Offscreen tiny noise tile for organic 24fps film grain
    const grainTile = document.createElement("canvas");
    grainTile.width = 128;
    grainTile.height = 128;
    const grainCtx = grainTile.getContext("2d");

    const spawnParticles = () => {
      if (width <= 0 || height <= 0) return;
      const baseCount =
        kind === "rain" || kind === "lightning"
          ? 95
          : kind === "snow"
            ? 65
            : kind === "petals"
              ? 36
              : kind === "sunbeams"
                ? 44
                : kind === "sparks"
                  ? 42
                  : kind === "fog"
                    ? 14
                    : 0;
      const count = Math.max(4, Math.round(baseCount * intensity));
      particles = Array.from({ length: count }, (_, idx) => {
        const depth = 0.45 + ((idx * 37) % 100) / 100 * 0.75;
        return {
          x: Math.random() * width,
          y: Math.random() * height,
          vx: (Math.random() - 0.5) * 20,
          vy: 0,
          size: (1 + Math.random() * 2.2) * depth * scaleMult,
          alpha: (0.35 + Math.random() * 0.55) * depth,
          phase: Math.random() * Math.PI * 2,
          rot: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 2.2,
          depth,
        };
      });
    };

    const updateDimensions = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const nextW = Math.max(1, Math.round(rect.width));
      const nextH = Math.max(1, Math.round(rect.height));
      if (nextW !== width || nextH !== height) {
        width = nextW;
        height = nextH;
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        spawnParticles();
      }
    };

    updateDimensions();
    const ro = new ResizeObserver(updateDimensions);
    ro.observe(canvas);

    let prevTime = performance.now();

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;

      if (width > 0 && height > 0) {
        if (kind === "filmGrain") {
          if (now - lastGrainDraw > 42 && grainCtx) {
            lastGrainDraw = now;
            const imgData = grainCtx.createImageData(128, 128);
            const buf = imgData.data;
            for (let i = 0; i < buf.length; i += 4) {
              const v = (Math.random() * 255) | 0;
              buf[i] = v;
              buf[i + 1] = v;
              buf[i + 2] = v;
              buf[i + 3] = Math.round(36 * intensity * masterOpacity);
            }
            grainCtx.putImageData(imgData, 0, 0);
            ctx.clearRect(0, 0, width, height);
            const pat = ctx.createPattern(grainTile, "repeat");
            if (pat) {
              ctx.save();
              ctx.translate((Math.random() * 64) | 0, (Math.random() * 64) | 0);
              ctx.fillStyle = pat;
              ctx.fillRect(-64, -64, width + 128, height + 128);
              ctx.restore();
            }
            // Subtle vintage cinema vignette
            const vig = ctx.createRadialGradient(
              width * 0.5,
              height * 0.5,
              Math.min(width, height) * 0.32,
              width * 0.5,
              height * 0.5,
              Math.max(width, height) * 0.72,
            );
            vig.addColorStop(0, "rgba(0,0,0,0)");
            vig.addColorStop(1, `rgba(0,0,0,${(0.32 * masterOpacity).toFixed(2)})`);
            ctx.fillStyle = vig;
            ctx.fillRect(0, 0, width, height);
          }
          rafId = requestAnimationFrame(render);
          return;
        }

        ctx.clearRect(0, 0, width, height);

        // Optional sunbeams volumetric rays
        if (kind === "sunbeams") {
          const [r, g, b] = hexToRgb(tint, [255, 224, 150]);
          ctx.save();
          ctx.globalCompositeOperation = "screen";
          for (let ray = 0; ray < 4; ray++) {
            const sway = Math.sin(now * 0.0004 * speed + ray * 1.4) * 28;
            const x0 = width * (0.12 + ray * 0.22) + sway;
            const grad = ctx.createLinearGradient(x0, 0, x0 + width * 0.25, height);
            const rayAlpha = (0.11 - ray * 0.015) * masterOpacity * Math.min(1.4, intensity);
            grad.addColorStop(0, `rgba(${r},${g},${b},${rayAlpha.toFixed(3)})`);
            grad.addColorStop(0.75, `rgba(${r},${g},${b},${(rayAlpha * 0.35).toFixed(3)})`);
            grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(x0 - width * 0.05, 0);
            ctx.lineTo(x0 + width * 0.09, 0);
            ctx.lineTo(x0 + width * 0.42 + wind * 80, height);
            ctx.lineTo(x0 + width * 0.14 + wind * 80, height);
            ctx.closePath();
            ctx.fill();
          }
          ctx.restore();
        }

        // Rain & Thunderstorm
        if (kind === "rain" || kind === "lightning") {
          const [r, g, b] = hexToRgb(tint, [186, 224, 255]);
          const windPx = (wind !== 0 ? wind : -0.28) * 340 * speed;
          const fallBase = height * 1.65 * speed;

          ctx.lineCap = "round";
          for (const p of particles) {
            const vy = fallBase * (0.75 + p.depth * 0.5);
            const vx = windPx * (0.8 + p.depth * 0.35);
            p.x += vx * dt;
            p.y += vy * dt;

            const streakLen = Math.max(12, height * 0.055 * p.depth * scaleMult);
            const dx = (vx / vy) * streakLen;

            if (p.y - streakLen > height) {
              p.y = -streakLen - Math.random() * 40;
              p.x = Math.random() * (width + 160) - 80;
            }
            if (p.x < -90) p.x += width + 180;
            if (p.x > width + 90) p.x -= width + 180;

            ctx.strokeStyle = `rgba(${r},${g},${b},${(p.alpha * 0.62 * masterOpacity).toFixed(3)})`;
            ctx.lineWidth = Math.max(1, 1.35 * p.depth * scaleMult);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - dx, p.y - streakLen);
            ctx.stroke();
          }

          // Subtle ground mist for heavy rain
          const mist = ctx.createLinearGradient(0, height * 0.78, 0, height);
          mist.addColorStop(0, `rgba(${r},${g},${b},0)`);
          mist.addColorStop(1, `rgba(${r},${g},${b},${(0.09 * masterOpacity * Math.min(1.5, intensity)).toFixed(3)})`);
          ctx.fillStyle = mist;
          ctx.fillRect(0, height * 0.78, width, height * 0.22);

          if (kind === "lightning") {
            if (now >= nextLightningAt) {
              lightningFlash = 0.88;
              // Double-strike chance
              nextLightningAt =
                Math.random() < 0.42
                  ? now + 130 + Math.random() * 90
                  : now + (2800 + Math.random() * 4800) / Math.max(0.4, speed);
            }
            if (lightningFlash > 0.01) {
              ctx.fillStyle = `rgba(235, 245, 255, ${(lightningFlash * masterOpacity).toFixed(3)})`;
              ctx.fillRect(0, 0, width, height);
              lightningFlash *= Math.pow(0.015, dt);
            }
          }
        } else if (kind === "snow") {
          const [r, g, b] = hexToRgb(tint, [245, 250, 255]);
          for (const p of particles) {
            const sway = Math.sin(now * 0.0016 * speed + p.phase) * 26 * p.depth;
            const vy = (38 + p.depth * 56) * speed;
            const vx = wind * 95 * speed + sway;
            p.x += vx * dt;
            p.y += vy * dt;

            if (p.y - p.size * 2 > height) {
              p.y = -p.size * 2 - Math.random() * 20;
              p.x = Math.random() * width;
            }
            if (p.x < -20) p.x += width + 40;
            if (p.x > width + 20) p.x -= width + 40;

            const rad = Math.max(1.4, p.size * 1.9);
            const gFlake = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
            const a = p.alpha * masterOpacity;
            gFlake.addColorStop(0, `rgba(${r},${g},${b},${a.toFixed(3)})`);
            gFlake.addColorStop(0.6, `rgba(${r},${g},${b},${(a * 0.55).toFixed(3)})`);
            gFlake.addColorStop(1, `rgba(${r},${g},${b},0)`);
            ctx.fillStyle = gFlake;
            ctx.beginPath();
            ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (kind === "petals") {
          const [r, g, b] = hexToRgb(tint, [255, 183, 206]);
          for (const p of particles) {
            const flutter = Math.sin(now * 0.0024 * speed + p.phase) * 38;
            const vy = (36 + p.depth * 44) * speed;
            const vx = (wind !== 0 ? wind * 120 : -36) * speed + flutter;
            p.x += vx * dt;
            p.y += vy * dt;
            p.rot += p.vRot * dt * speed;

            if (p.y - 16 > height) {
              p.y = -16;
              p.x = Math.random() * (width + 80) - 40;
            }
            if (p.x < -30) p.x += width + 60;
            if (p.x > width + 30) p.x -= width + 60;

            const rx = Math.max(3, p.size * 3.4);
            const ry = rx * (0.48 + 0.25 * Math.abs(Math.cos(p.rot * 1.5)));
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.rot);
            ctx.fillStyle = `rgba(${r},${g},${b},${(p.alpha * 0.88 * masterOpacity).toFixed(3)})`;
            ctx.beginPath();
            ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }
        } else if (kind === "sparks" || kind === "sunbeams") {
          const defaultRgb: [number, number, number] =
            kind === "sparks" ? [255, 196, 76] : [255, 236, 179];
          const [r, g, b] = hexToRgb(tint, defaultRgb);
          for (const p of particles) {
            const pulse = 0.55 + 0.45 * Math.sin(now * 0.0035 * speed + p.phase);
            const vy =
              kind === "sparks"
                ? -(28 + p.depth * 52) * speed
                : (8 + Math.sin(now * 0.001 + p.phase) * 14) * speed;
            const vx =
              wind * 65 * speed +
              Math.cos(now * 0.0018 * speed + p.phase) * 18 * p.depth;
            p.x += vx * dt;
            p.y += vy * dt;

            if (p.y < -20) {
              p.y = height + 16;
              p.x = Math.random() * width;
            } else if (p.y > height + 20) {
              p.y = -16;
              p.x = Math.random() * width;
            }
            if (p.x < -20) p.x += width + 40;
            if (p.x > width + 20) p.x -= width + 40;

            const glowR = Math.max(2.5, p.size * (kind === "sparks" ? 3.8 : 2.8));
            const gSpark = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
            const a = p.alpha * pulse * masterOpacity;
            gSpark.addColorStop(0, `rgba(255,255,255,${Math.min(1, a * 1.15).toFixed(3)})`);
            gSpark.addColorStop(0.35, `rgba(${r},${g},${b},${a.toFixed(3)})`);
            gSpark.addColorStop(1, `rgba(${r},${g},${b},0)`);
            ctx.fillStyle = gSpark;
            ctx.beginPath();
            ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (kind === "fog") {
          const [r, g, b] = hexToRgb(tint, [208, 222, 238]);
          for (const p of particles) {
            const vx = ((wind !== 0 ? wind * 48 : 18) * (0.5 + p.depth * 0.6)) * speed;
            p.x += vx * dt;
            const puffR = Math.max(width, height) * (0.22 + p.depth * 0.18) * scaleMult;
            if (vx >= 0 && p.x - puffR > width) p.x = -puffR;
            if (vx < 0 && p.x + puffR < 0) p.x = width + puffR;

            const yPos = height * (0.38 + (p.phase / (Math.PI * 2)) * 0.58);
            const gFog = ctx.createRadialGradient(p.x, yPos, 0, p.x, yPos, puffR);
            const a = 0.14 * p.depth * masterOpacity * Math.min(1.6, intensity);
            gFog.addColorStop(0, `rgba(${r},${g},${b},${a.toFixed(3)})`);
            gFog.addColorStop(0.55, `rgba(${r},${g},${b},${(a * 0.45).toFixed(3)})`);
            gFog.addColorStop(1, `rgba(${r},${g},${b},0)`);
            ctx.fillStyle = gFog;
            ctx.beginPath();
            ctx.arc(p.x, yPos, puffR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [kind, intensity, speed, wind, masterOpacity, scaleMult, tint, reduced]);

  if (reduced || !kind || kind === "none") return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-18 h-full w-full"
    />
  );
}
