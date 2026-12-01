import { useThemeStore } from "@/store/themeStore";
import { useReaderSettingsStore } from "@/store/readerSettingsStore";

interface AmbientThemeBackdropProps {
  intensity?: "home" | "subtle";
}

const BERRY_MOTES = [
  { left: "8%", top: "78%", size: 5, dur: "14s", delay: "0s", alt: false },
  { left: "19%", top: "64%", size: 3.5, dur: "18s", delay: "-4s", alt: true },
  { left: "31%", top: "84%", size: 4.5, dur: "16s", delay: "-9s", alt: false },
  { left: "46%", top: "72%", size: 3, dur: "20s", delay: "-2s", alt: true },
  { left: "59%", top: "86%", size: 5.5, dur: "15s", delay: "-7s", alt: false },
  { left: "73%", top: "68%", size: 4, dur: "19s", delay: "-11s", alt: true },
  { left: "84%", top: "82%", size: 4.5, dur: "17s", delay: "-5s", alt: false },
  { left: "92%", top: "60%", size: 3.5, dur: "21s", delay: "-13s", alt: true },
];

const WIND_STREAMS = [
  { top: "16%", dur: "22s", delay: "0s", scale: 1 },
  { top: "38%", dur: "28s", delay: "-8s", scale: 0.85 },
  { top: "62%", dur: "25s", delay: "-15s", scale: 1.1 },
  { top: "81%", dur: "30s", delay: "-4s", scale: 0.9 },
];

const GROVE_LEAVES = [
  { left: "12%", dur: "19s", delay: "0s", size: 11 },
  { left: "28%", dur: "23s", delay: "-6s", size: 9 },
  { left: "48%", dur: "21s", delay: "-12s", size: 12 },
  { left: "67%", dur: "25s", delay: "-3s", size: 10 },
  { left: "83%", dur: "20s", delay: "-9s", size: 11 },
  { left: "93%", dur: "24s", delay: "-15s", size: 8.5 },
];

const GROVE_FIREFLIES = [
  { left: "16%", top: "30%", dur: "9s", delay: "0s" },
  { left: "37%", top: "56%", dur: "11s", delay: "-3s" },
  { left: "63%", top: "26%", dur: "10s", delay: "-6s" },
  { left: "78%", top: "64%", dur: "12s", delay: "-2s" },
  { left: "89%", top: "38%", dur: "9.5s", delay: "-5s" },
];

/**
 * Pure CSS GPU-composited ambient backdrop tailored to KOMA's 3 signature themes:
 * - `midnight-berry`: drifting ruby & ice-cyan ink embers over deep aurora glow
 * - `wind-atrium`: airy cerulean wind-ribbons & floating gallery sun-motes
 * - `quiet-grove`: warm botanical leaves & gentle lantern fireflies
 */
export function AmbientThemeBackdrop({
  intensity = "home",
}: AmbientThemeBackdropProps) {
  const palette = useThemeStore((s) => s.palette);
  const mode = useThemeStore((s) => s.mode);
  const reducedMotion = useReaderSettingsStore((s) => s.reducedMotion);

  const opacityClass =
    intensity === "home"
      ? mode === "dark"
        ? "opacity-100"
        : "opacity-80"
      : mode === "dark"
        ? "opacity-55"
        : "opacity-45";

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none fixed inset-0 z-0 overflow-hidden select-none transition-opacity duration-700 ${opacityClass}`}
    >
      {/* ====================================================================
          THEME 1: MIDNIGHT BERRY — Ruby & Ice-Cyan Ink Sparks + Aurora
          ==================================================================== */}
      {palette === "midnight-berry" && (
        <>
          <div
            className="koma-gpu-layer koma-orb-a absolute -left-24 -top-24 h-[420px] w-[420px] rounded-full blur-[110px]"
            style={{
              background:
                mode === "dark"
                  ? "radial-gradient(circle, rgba(184,29,78,0.20) 0%, rgba(184,29,78,0) 72%)"
                  : "radial-gradient(circle, rgba(140,18,59,0.13) 0%, rgba(140,18,59,0) 72%)",
            }}
          />
          <div
            className="koma-gpu-layer koma-orb-b absolute -right-28 top-[28%] h-[460px] w-[460px] rounded-full blur-[120px]"
            style={{
              background:
                mode === "dark"
                  ? "radial-gradient(circle, rgba(108,194,220,0.14) 0%, rgba(21,69,99,0) 72%)"
                  : "radial-gradient(circle, rgba(17,70,101,0.11) 0%, rgba(17,70,101,0) 72%)",
            }}
          />
          {!reducedMotion &&
            intensity === "home" &&
            BERRY_MOTES.map((m, idx) => (
              <span
                key={idx}
                style={{
                  left: m.left,
                  top: m.top,
                  width: `${m.size}px`,
                  height: `${m.size}px`,
                  animationDuration: m.dur,
                  animationDelay: m.delay,
                  backgroundColor: m.alt
                    ? mode === "dark"
                      ? "rgba(108, 194, 220, 0.65)"
                      : "rgba(17, 70, 101, 0.42)"
                    : mode === "dark"
                      ? "rgba(232, 62, 116, 0.72)"
                      : "rgba(140, 18, 59, 0.45)",
                  boxShadow: m.alt
                    ? "0 0 10px rgba(108, 194, 220, 0.45)"
                    : "0 0 12px rgba(212, 38, 93, 0.5)",
                }}
                className="koma-gpu-layer koma-mote-rise absolute rounded-full"
              />
            ))}
        </>
      )}

      {/* ====================================================================
          THEME 2: WIND ATRIUM — Cerulean Wind Ribbons & Warm Sky Glow
          ==================================================================== */}
      {palette === "wind-atrium" && (
        <>
          <div
            className="koma-gpu-layer koma-orb-a absolute left-[8%] -top-28 h-[440px] w-[520px] rounded-full blur-[115px]"
            style={{
              background:
                mode === "dark"
                  ? "radial-gradient(circle, rgba(110,193,216,0.18) 0%, rgba(110,193,216,0) 72%)"
                  : "radial-gradient(circle, rgba(34,118,158,0.15) 0%, rgba(34,118,158,0) 72%)",
            }}
          />
          <div
            className="koma-gpu-layer koma-orb-b absolute right-[4%] bottom-[8%] h-[380px] w-[440px] rounded-full blur-[110px]"
            style={{
              background:
                mode === "dark"
                  ? "radial-gradient(circle, rgba(149,200,204,0.13) 0%, rgba(149,200,204,0) 72%)"
                  : "radial-gradient(circle, rgba(44,109,117,0.12) 0%, rgba(44,109,117,0) 72%)",
            }}
          />
          {!reducedMotion &&
            intensity === "home" &&
            WIND_STREAMS.map((w, idx) => (
              <svg
                key={idx}
                viewBox="0 0 600 80"
                fill="none"
                style={{
                  top: w.top,
                  animationDuration: w.dur,
                  animationDelay: w.delay,
                  transform: `scale(${w.scale})`,
                }}
                className="koma-gpu-layer koma-wind-glide absolute -left-[35%] h-20 w-[520px]"
              >
                <path
                  d="M 10 45 Q 160 10, 310 42 T 590 34"
                  stroke={
                    mode === "dark"
                      ? "rgba(110, 193, 216, 0.24)"
                      : "rgba(34, 118, 158, 0.20)"
                  }
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <path
                  d="M 60 58 Q 210 28, 360 54 T 560 48"
                  stroke={
                    mode === "dark"
                      ? "rgba(149, 200, 204, 0.14)"
                      : "rgba(44, 109, 117, 0.13)"
                  }
                  strokeWidth="1.1"
                  strokeLinecap="round"
                />
              </svg>
            ))}
        </>
      )}

      {/* ====================================================================
          THEME 3: QUIET GROVE — Botanical Drifting Leaves & Lantern Fireflies
          ==================================================================== */}
      {palette === "quiet-grove" && (
        <>
          <div
            className="koma-gpu-layer koma-orb-a absolute -left-20 top-[6%] h-[420px] w-[460px] rounded-full blur-[115px]"
            style={{
              background:
                mode === "dark"
                  ? "radial-gradient(circle, rgba(150,184,92,0.16) 0%, rgba(46,77,24,0) 72%)"
                  : "radial-gradient(circle, rgba(53,89,22,0.14) 0%, rgba(53,89,22,0) 72%)",
            }}
          />
          <div
            className="koma-gpu-layer koma-orb-b absolute right-[6%] top-[36%] h-[400px] w-[400px] rounded-full blur-[115px]"
            style={{
              background:
                mode === "dark"
                  ? "radial-gradient(circle, rgba(197,194,134,0.15) 0%, rgba(197,194,134,0) 72%)"
                  : "radial-gradient(circle, rgba(89,107,44,0.12) 0%, rgba(89,107,44,0) 72%)",
            }}
          />

          {!reducedMotion && intensity === "home" && (
            <>
              {GROVE_FIREFLIES.map((f, idx) => (
                <span
                  key={`ff-${idx}`}
                  style={{
                    left: f.left,
                    top: f.top,
                    animationDuration: f.dur,
                    animationDelay: f.delay,
                    backgroundColor:
                      mode === "dark"
                        ? "rgba(222, 217, 142, 0.78)"
                        : "rgba(89, 107, 44, 0.45)",
                    boxShadow:
                      mode === "dark"
                        ? "0 0 14px rgba(222, 217, 142, 0.65)"
                        : "0 0 8px rgba(89, 107, 44, 0.3)",
                  }}
                  className="koma-gpu-layer koma-firefly-float absolute h-1.5 w-1.5 rounded-full"
                />
              ))}

              {GROVE_LEAVES.map((lf, idx) => (
                <span
                  key={`lf-${idx}`}
                  style={{
                    left: lf.left,
                    width: `${lf.size}px`,
                    height: `${Math.round(lf.size * 0.58)}px`,
                    animationDuration: lf.dur,
                    animationDelay: lf.delay,
                    backgroundColor:
                      mode === "dark"
                        ? "rgba(150, 184, 92, 0.34)"
                        : "rgba(53, 89, 22, 0.24)",
                  }}
                  className="koma-gpu-layer koma-leaf-fall absolute -top-6 rounded-tl-full rounded-br-full"
                />
              ))}
            </>
          )}
        </>
      )}
    </div>
  );
}
