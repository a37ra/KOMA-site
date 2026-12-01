import type { AudioChannel } from "@/types/koma";

interface LoopSlotState {
  el: HTMLAudioElement | null;
  url: string | null;
  baseVol: number;
  pending: { url: string; baseVolume: number; crossfadeMs: number } | null;
  fadeTimer: number | null;
}

/**
 * Multi-Channel Mobile-Safe Reader & Studio Audio Controller:
 * - Runs `bgm` (music) and `ambient` (rain/wind/city) on TWO independent simultaneous loop channels
 *   with smooth `crossfadeMs` volume transitions and explicit `fadeOut` support.
 * - Plays polyphonic one-shot `sfx` concurrently without interrupting music or atmosphere.
 * - Queues blocked mobile autoplay tracks cleanly until the reader's first screen tap.
 * - Includes an isolated Studio `▶ / ⏹` preview player for instant listening in SceneInspector.
 */
class ReaderAudioController {
  private bgm: LoopSlotState = {
    el: null,
    url: null,
    baseVol: 0.65,
    pending: null,
    fadeTimer: null,
  };
  private ambient: LoopSlotState = {
    el: null,
    url: null,
    baseVol: 0.6,
    pending: null,
    fadeTimer: null,
  };

  private studioPreviewEl: HTMLAudioElement | null = null;
  private studioPreviewUrl: string | null = null;
  private studioListeners = new Set<() => void>();

  private muted = false;
  private masterLoopVol = 0.65;
  private sfxVol = 0.75;
  private gestureBound = false;
  private audioCtx: AudioContext | null = null;
  private lastBlipAt = 0;
  private sceneTimers: number[] = [];

  clearSceneScheduleTimers() {
    if (typeof window === "undefined") return;
    for (const id of this.sceneTimers) {
      window.clearTimeout(id);
    }
    this.sceneTimers = [];
  }

  private ensureGestureUnlock() {
    if (this.gestureBound || typeof window === "undefined") return;
    this.gestureBound = true;

    const unlock = () => {
      if (this.muted) return;
      if (this.bgm.pending) {
        const p = this.bgm.pending;
        this.bgm.pending = null;
        this.playLoopSlot(this.bgm, p.url, p.baseVolume, p.crossfadeMs);
      }
      if (this.ambient.pending) {
        const p = this.ambient.pending;
        this.ambient.pending = null;
        this.playLoopSlot(this.ambient, p.url, p.baseVolume, p.crossfadeMs);
      }
    };

    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
  }

  configure(muted: boolean, ambientVol: number, sfxVol: number) {
    this.muted = muted;
    this.masterLoopVol = ambientVol;
    this.sfxVol = sfxVol;

    for (const slot of [this.bgm, this.ambient]) {
      if (slot.el) {
        slot.el.muted = muted;
        slot.el.volume = Math.max(0, Math.min(1, slot.baseVol * ambientVol));
        if (!muted && slot.el.paused && slot.url) {
          slot.el.play().catch(() => {
            slot.pending = {
              url: slot.url!,
              baseVolume: slot.baseVol,
              crossfadeMs: 400,
            };
          });
        }
      }
    }
  }

  playTrack(
    url: string,
    channel: AudioChannel,
    baseVolume = 0.65,
    loop = true,
    crossfadeMs = 700,
    action?: string,
    startSec?: number,
    endSec?: number,
  ) {
    this.ensureGestureUnlock();

    const triggerNow = () => {
      if (action === "stop") {
        if (channel === "bgm") {
          this.fadeOutSlot(this.bgm, 0);
        } else if (channel === "ambient") {
          this.fadeOutSlot(this.ambient, 0);
        }
        return;
      }

      if (action === "fadeOut") {
        if (channel === "bgm") {
          this.fadeOutSlot(this.bgm, crossfadeMs);
        } else if (channel === "ambient") {
          this.fadeOutSlot(this.ambient, crossfadeMs);
        }
        return;
      }

      if (!url) return;

      if (channel === "bgm") {
        this.playLoopSlot(this.bgm, url, baseVolume, crossfadeMs);
      } else if (channel === "ambient") {
        this.playLoopSlot(this.ambient, url, baseVolume, crossfadeMs);
      } else if (loop && channel !== "sfx") {
        this.playLoopSlot(this.bgm, url, baseVolume, crossfadeMs);
      } else {
        this.playSfx(url, baseVolume, endSec && startSec !== undefined ? Math.max(0.1, endSec - startSec) : endSec);
      }
    };

    const delayMs = startSec && startSec > 0 ? Math.round(startSec * 1000) : 0;
    if (delayMs > 0 && typeof window !== "undefined") {
      const tid = window.setTimeout(triggerNow, delayMs);
      this.sceneTimers.push(tid);
    } else {
      triggerNow();
    }

    if (
      endSec !== undefined &&
      endSec > (startSec ?? 0) &&
      (channel === "bgm" || channel === "ambient") &&
      action !== "fadeOut" &&
      action !== "stop" &&
      typeof window !== "undefined"
    ) {
      const stopAtMs = Math.round(endSec * 1000);
      const tid = window.setTimeout(() => {
        if (channel === "bgm") {
          this.fadeOutSlot(this.bgm, Math.min(crossfadeMs, 400));
        } else {
          this.fadeOutSlot(this.ambient, Math.min(crossfadeMs, 400));
        }
      }, stopAtMs);
      this.sceneTimers.push(tid);
    }
  }

  private clearSlotTimer(slot: LoopSlotState) {
    if (slot.fadeTimer !== null && typeof window !== "undefined") {
      window.clearInterval(slot.fadeTimer);
      slot.fadeTimer = null;
    }
  }

  private fadeOutDetachedElement(el: HTMLAudioElement, durationMs: number) {
    if (typeof window === "undefined" || durationMs <= 40 || el.paused) {
      try {
        el.pause();
        el.src = "";
      } catch {
        // ignore
      }
      return;
    }
    const steps = 12;
    const stepMs = Math.max(16, Math.round(durationMs / steps));
    const startVol = el.volume;
    let tick = 0;
    const timer = window.setInterval(() => {
      tick += 1;
      const ratio = Math.max(0, 1 - tick / steps);
      try {
        el.volume = Math.max(0, Math.min(1, startVol * ratio));
      } catch {
        // ignore
      }
      if (tick >= steps) {
        window.clearInterval(timer);
        try {
          el.pause();
          el.src = "";
        } catch {
          // ignore
        }
      }
    }, stepMs);
  }

  private fadeOutSlot(slot: LoopSlotState, crossfadeMs = 600) {
    this.clearSlotTimer(slot);
    slot.pending = null;
    slot.url = null;
    if (slot.el) {
      const old = slot.el;
      slot.el = null;
      this.fadeOutDetachedElement(old, crossfadeMs);
    }
  }

  private playLoopSlot(
    slot: LoopSlotState,
    url: string,
    baseVolume: number,
    crossfadeMs: number,
  ) {
    const targetVol = Math.max(
      0,
      Math.min(1, baseVolume * this.masterLoopVol),
    );

    if (slot.url === url && slot.el) {
      slot.baseVol = baseVolume;
      slot.el.muted = this.muted;
      slot.el.volume = targetVol;
      if (!this.muted && slot.el.paused) {
        slot.el.play().catch(() => {
          slot.pending = { url, baseVolume, crossfadeMs };
        });
      }
      return;
    }

    // Smoothly crossfade out previous track on this channel while fading in new track
    this.clearSlotTimer(slot);
    if (slot.el) {
      const prevEl = slot.el;
      slot.el = null;
      this.fadeOutDetachedElement(prevEl, crossfadeMs);
    }

    const audio = new Audio(url);
    audio.loop = true;
    audio.preload = "auto";
    audio.muted = this.muted;
    const useRamp = crossfadeMs >= 80 && !this.muted && typeof window !== "undefined";
    audio.volume = useRamp ? 0.01 : targetVol;

    slot.el = audio;
    slot.url = url;
    slot.baseVol = baseVolume;

    if (!this.muted) {
      audio
        .play()
        .then(() => {
          if (!useRamp || slot.el !== audio) {
            audio.volume = targetVol;
            return;
          }
          const steps = 12;
          const stepMs = Math.max(16, Math.round(crossfadeMs / steps));
          let tick = 0;
          slot.fadeTimer = window.setInterval(() => {
            if (slot.el !== audio) {
              this.clearSlotTimer(slot);
              return;
            }
            tick += 1;
            const currTarget = Math.max(
              0,
              Math.min(1, slot.baseVol * this.masterLoopVol),
            );
            audio.volume = Math.min(currTarget, currTarget * (tick / steps));
            if (tick >= steps) {
              this.clearSlotTimer(slot);
            }
          }, stepMs);
        })
        .catch((err) => {
          if (
            !err ||
            err.name === "NotAllowedError" ||
            err.name === "AbortError"
          ) {
            slot.pending = { url, baseVolume, crossfadeMs };
          }
        });
    } else {
      slot.pending = { url, baseVolume, crossfadeMs };
    }
  }

  private playSfx(url: string, baseVolume: number, maxDurationSec?: number) {
    if (this.muted || this.sfxVol <= 0.01) return;
    try {
      const sfx = new Audio(url);
      sfx.loop = false;
      sfx.volume = Math.max(0, Math.min(1, baseVolume * this.sfxVol));
      sfx.play().catch(() => {
        // Ignore mobile autoplay block on non-essential SFX
      });
      if (maxDurationSec && maxDurationSec > 0 && typeof window !== "undefined") {
        const tid = window.setTimeout(() => {
          try {
            sfx.pause();
            sfx.src = "";
          } catch {
            // ignore
          }
        }, Math.round(maxDurationSec * 1000));
        this.sceneTimers.push(tid);
      }
    } catch {
      // Ignore audio element errors
    }
  }

  playVoiceBlip(pitch?: string) {
    if (!pitch || pitch === "none" || this.muted || this.sfxVol <= 0.02) return;
    if (typeof window === "undefined") return;
    const nowMs = performance.now();
    if (nowMs - this.lastBlipAt < 46) return;
    this.lastBlipAt = nowMs;

    try {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctx) return;
      if (!this.audioCtx) {
        this.audioCtx = new Ctx();
      }
      if (this.audioCtx.state === "suspended") {
        void this.audioCtx.resume();
      }
      const ctx = this.audioCtx;
      const t0 = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      const baseFreq =
        pitch === "bright" ? 540 : pitch === "deep" ? 195 : 340;
      const jitter = (Math.random() - 0.5) * 26;
      osc.type = pitch === "soft" ? "sine" : "triangle";
      osc.frequency.setValueAtTime(baseFreq + jitter, t0);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(90, baseFreq * 0.88),
        t0 + 0.032,
      );

      const peak = Math.min(0.09, 0.055 * this.sfxVol);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.034);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.036);
    } catch {
      // Ignore WebAudio context restrictions before gesture
    }
  }

  stopAmbient() {
    this.clearSceneScheduleTimers();
    this.fadeOutSlot(this.bgm, 0);
    this.fadeOutSlot(this.ambient, 0);
  }

  // ==========================================================================
  // STUDIO INLINE PREVIEW PLAYER (`▶` / `⏹` inside SceneInspector)
  // ==========================================================================
  subscribeStudioPreview(cb: () => void): () => void {
    this.studioListeners.add(cb);
    return () => {
      this.studioListeners.delete(cb);
    };
  }

  private notifyStudioListeners() {
    for (const cb of this.studioListeners) cb();
  }

  getStudioPreviewUrl(): string | null {
    return this.studioPreviewUrl;
  }

  toggleStudioPreview(url: string, volume = 0.7, loop = false) {
    if (!url) return;
    if (this.studioPreviewUrl === url && this.studioPreviewEl) {
      this.stopStudioPreview();
      return;
    }
    this.stopStudioPreview();
    try {
      const el = new Audio(url);
      el.loop = loop;
      el.volume = Math.max(0.05, Math.min(1, volume));
      el.addEventListener("ended", () => {
        if (this.studioPreviewEl === el) {
          this.studioPreviewEl = null;
          this.studioPreviewUrl = null;
          this.notifyStudioListeners();
        }
      });
      this.studioPreviewEl = el;
      this.studioPreviewUrl = url;
      this.notifyStudioListeners();
      el.play().catch(() => {
        this.stopStudioPreview();
      });
    } catch {
      this.stopStudioPreview();
    }
  }

  stopStudioPreview() {
    if (this.studioPreviewEl) {
      try {
        this.studioPreviewEl.pause();
        this.studioPreviewEl.src = "";
      } catch {
        // ignore
      }
      this.studioPreviewEl = null;
    }
    if (this.studioPreviewUrl !== null) {
      this.studioPreviewUrl = null;
      this.notifyStudioListeners();
    }
  }
}

export const readerAudio = new ReaderAudioController();
