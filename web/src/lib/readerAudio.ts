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
  private customBlipBuffers = new Map<string, AudioBuffer>();
  private loadingBlipUrls = new Set<string>();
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

  private getOrCreateAudioContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;
    if (!this.audioCtx) {
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === "suspended") {
      void this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  preloadCustomBlip(url?: string) {
    if (!url || typeof window === "undefined") return;
    const clean = url.trim();
    if (
      !clean ||
      this.customBlipBuffers.has(clean) ||
      this.loadingBlipUrls.has(clean)
    ) {
      return;
    }
    const ctx = this.getOrCreateAudioContext();
    if (!ctx) return;
    this.loadingBlipUrls.add(clean);
    fetch(clean)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error("404"))))
      .then((buf) => ctx.decodeAudioData(buf))
      .then((decoded) => {
        this.customBlipBuffers.set(clean, decoded);
      })
      .catch(() => {
        // Fallback to HTMLAudioElement or synth if decoding fails
      })
      .finally(() => {
        this.loadingBlipUrls.delete(clean);
      });
  }

  /**
   * Plays a crisp typewriter / voice blip per character.
   * Supports presets (`typewriter`, `soft`, `bright`, `deep`, `retro`, `whisper`)
   * AND custom uploaded audio URLs (`customUrl` or `pitch` starting with `/` or `http`).
   */
  playVoiceBlip(pitch?: string, customUrl?: string, forceAudible = false) {
    const resolvedUrl =
      customUrl?.trim() ||
      (pitch &&
      (pitch.startsWith("/") ||
        pitch.startsWith("http://") ||
        pitch.startsWith("https://"))
        ? pitch.trim()
        : "");

    if (!resolvedUrl && (!pitch || pitch === "none")) return;
    if (!forceAudible && (this.muted || this.sfxVol <= 0.02)) return;
    if (typeof window === "undefined") return;

    const nowMs = performance.now();
    const minGap = pitch === "typewriter" ? 34 : 40;
    if (!forceAudible && nowMs - this.lastBlipAt < minGap) return;
    this.lastBlipAt = nowMs;

    const effectiveVol = forceAudible ? Math.max(0.65, this.sfxVol) : this.sfxVol;

    // 1. Custom uploaded typewriter / voice sample
    if (resolvedUrl) {
      const ctx = this.getOrCreateAudioContext();
      const cached = this.customBlipBuffers.get(resolvedUrl);
      if (ctx && cached) {
        try {
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = cached;
          src.playbackRate.value = 0.97 + Math.random() * 0.06;
          gain.gain.value = Math.min(0.6, 0.38 * effectiveVol);
          src.connect(gain);
          gain.connect(ctx.destination);
          src.start(0, 0, Math.min(cached.duration, 0.22));
          return;
        } catch {
          // fall through to HTMLAudio
        }
      } else {
        this.preloadCustomBlip(resolvedUrl);
      }
      try {
        const el = new Audio(resolvedUrl);
        el.volume = Math.min(0.7, 0.42 * effectiveVol);
        el.playbackRate = 0.97 + Math.random() * 0.06;
        el.play().catch(() => {});
      } catch {
        // ignore
      }
      return;
    }

    // 2. Crisp procedural WebAudio synthesizer presets
    try {
      const ctx = this.getOrCreateAudioContext();
      if (!ctx) return;
      const t0 = ctx.currentTime;

      if (pitch === "typewriter") {
        // Authentic mechanical typewriter key strike: short filtered noise click + woody body thud
        const noiseLen = Math.floor(ctx.sampleRate * 0.022);
        const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
        const ch = noiseBuf.getChannelData(0);
        for (let i = 0; i < noiseLen; i++) {
          const env = Math.pow(1 - i / noiseLen, 2.6);
          ch[i] = (Math.random() * 2 - 1) * env;
        }
        const noiseSrc = ctx.createBufferSource();
        noiseSrc.buffer = noiseBuf;
        const filter = ctx.createBiquadFilter();
        filter.type = "bandpass";
        filter.frequency.value = 2100 + (Math.random() - 0.5) * 450;
        filter.Q.value = 2.2;
        const nGain = ctx.createGain();
        nGain.gain.value = Math.min(0.45, 0.28 * effectiveVol);
        noiseSrc.connect(filter);
        filter.connect(nGain);
        nGain.connect(ctx.destination);
        noiseSrc.start(t0);

        const bodyOsc = ctx.createOscillator();
        const bodyGain = ctx.createGain();
        bodyOsc.type = "triangle";
        bodyOsc.frequency.setValueAtTime(190 + Math.random() * 35, t0);
        bodyOsc.frequency.exponentialRampToValueAtTime(75, t0 + 0.025);
        bodyGain.gain.setValueAtTime(Math.min(0.28, 0.16 * effectiveVol), t0);
        bodyGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.028);
        bodyOsc.connect(bodyGain);
        bodyGain.connect(ctx.destination);
        bodyOsc.start(t0);
        bodyOsc.stop(t0 + 0.03);
        return;
      }

      if (pitch === "whisper") {
        const len = Math.floor(ctx.sampleRate * 0.028);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const ch = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const flt = ctx.createBiquadFilter();
        flt.type = "bandpass";
        flt.frequency.value = 1350 + (Math.random() - 0.5) * 220;
        flt.Q.value = 3.5;
        const g = ctx.createGain();
        g.gain.value = Math.min(0.32, 0.18 * effectiveVol);
        src.connect(flt);
        flt.connect(g);
        g.connect(ctx.destination);
        src.start(t0);
        return;
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      const baseFreq =
        pitch === "bright"
          ? 560
          : pitch === "deep"
            ? 195
            : pitch === "retro"
              ? 440
              : 350;
      const jitter = (Math.random() - 0.5) * (pitch === "retro" ? 60 : 30);
      osc.type =
        pitch === "soft"
          ? "sine"
          : pitch === "retro"
            ? "square"
            : "triangle";
      osc.frequency.setValueAtTime(baseFreq + jitter, t0);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(95, baseFreq * (pitch === "retro" ? 1.08 : 0.88)),
        t0 + 0.042,
      );

      const peakScale = pitch === "retro" ? 0.12 : 0.22;
      const peak = Math.min(0.35, peakScale * effectiveVol);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.046);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.048);
    } catch {
      // Ignore WebAudio context restrictions before gesture
    }
  }

  /** Plays a short 4-note burst so the author can audition a typewriter voice in Studio. */
  previewVoiceSample(pitch?: string, customUrl?: string) {
    if (typeof window === "undefined") return;
    if (customUrl) this.preloadCustomBlip(customUrl);
    [0, 75, 150, 225].forEach((ms) => {
      window.setTimeout(() => {
        this.playVoiceBlip(pitch || "typewriter", customUrl, true);
      }, ms);
    });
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
