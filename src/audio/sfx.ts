/**
 * SPIKE · Sistema centralizado de efectos de sonido (SFX).
 *
 * Síntesis armónica original mediante Web Audio API (marimba, celesta,
 * campanitas y toques cálidos de madera), sin archivos externos con derechos
 * de autor, con latencia cero, gestión de concurrencia, desbloqueo por
 * interacción del usuario y persistencia de preferencias.
 */

export type SfxName =
  | 'select'
  | 'button'
  | 'nav'
  | 'modalOpen'
  | 'modalClose'
  | 'dragPick'
  | 'dragDrop'
  | 'next'
  | 'correct'
  | 'wrong'
  | 'wordComplete'
  | 'levelComplete'
  | 'unlock'

export interface AudioPrefs {
  enabled: boolean
  volume: number // 0..1
}

const STORAGE_KEY = 'spike-audio-prefs-v1'
const DEFAULT_PREFS: AudioPrefs = { enabled: true, volume: 0.75 }

type Priority = 1 | 2 | 3 // 1 = UI, 2 = actividad, 3 = celebración

const PRIORITY: Record<SfxName, Priority> = {
  button: 1,
  nav: 1,
  modalOpen: 1,
  modalClose: 1,
  select: 2,
  dragPick: 2,
  dragDrop: 2,
  next: 2,
  correct: 3,
  wrong: 3,
  wordComplete: 3,
  levelComplete: 3,
  unlock: 3,
}

const DEBOUNCE_MS: Record<SfxName, number> = {
  button: 90,
  nav: 120,
  modalOpen: 140,
  modalClose: 140,
  select: 80,
  dragPick: 120,
  dragDrop: 90,
  next: 180,
  correct: 350,
  wrong: 350,
  wordComplete: 1400,
  levelComplete: 900,
  unlock: 500,
}

function clampVolume(v: number): number {
  if (!Number.isFinite(v)) return DEFAULT_PREFS.volume
  return Math.max(0, Math.min(1, Math.round(v * 100) / 100))
}

function loadPrefs(): AudioPrefs {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_PREFS }
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PREFS.enabled,
      volume: typeof parsed.volume === 'number' ? clampVolume(parsed.volume) : DEFAULT_PREFS.volume,
    }
  } catch {
    return { ...DEFAULT_PREFS }
  }
}

function persistPrefs(prefs: AudioPrefs) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

type VoiceKind = 'marimba' | 'bell' | 'pop' | 'soft'

interface NoteSpec {
  /** Offset from start in seconds */
  at: number
  /** Start frequency in Hz */
  freq: number
  /** Optional end frequency for gentle pitch glide */
  endFreq?: number
  /** Duration in seconds */
  dur: number
  /** Relative gain 0..1 */
  gain: number
  kind: VoiceKind
}

/** Musical recipes crafted for SPIKE's warm, friendly, magical identity. */
const RECIPES: Record<SfxName, NoteSpec[]> = {
  // Subtle rounded UI button click (~105 ms)
  button: [
    { at: 0, freq: 440, endFreq: 520, dur: 0.095, gain: 0.24, kind: 'pop' },
  ],
  // Warm interactive answer/option click (~115 ms)
  select: [
    { at: 0, freq: 523.25, endFreq: 659.25, dur: 0.11, gain: 0.28, kind: 'marimba' },
  ],
  // Discreet two-tone tab navigation (~145 ms)
  nav: [
    { at: 0, freq: 392.0, dur: 0.075, gain: 0.18, kind: 'soft' },
    { at: 0.055, freq: 493.88, dur: 0.09, gain: 0.2, kind: 'soft' },
  ],
  // Gentle ascending sheet/modal open (~175 ms)
  modalOpen: [
    { at: 0, freq: 440.0, dur: 0.09, gain: 0.17, kind: 'soft' },
    { at: 0.06, freq: 587.33, dur: 0.115, gain: 0.2, kind: 'soft' },
  ],
  // Gentle descending sheet/modal close (~155 ms)
  modalClose: [
    { at: 0, freq: 523.25, dur: 0.08, gain: 0.16, kind: 'soft' },
    { at: 0.055, freq: 392.0, dur: 0.1, gain: 0.15, kind: 'soft' },
  ],
  // Light ascending pop when picking up a draggable letter (~100 ms)
  dragPick: [
    { at: 0, freq: 460, endFreq: 700, dur: 0.095, gain: 0.24, kind: 'pop' },
  ],
  // Satisfying warm snap when dropping a letter into a slot (~165 ms)
  dragDrop: [
    { at: 0, freq: 523.25, dur: 0.11, gain: 0.28, kind: 'marimba' },
    { at: 0.045, freq: 659.25, dur: 0.12, gain: 0.25, kind: 'marimba' },
  ],
  // Brief discreet transition to the next exercise (~190 ms)
  next: [
    { at: 0, freq: 392.0, dur: 0.08, gain: 0.16, kind: 'marimba' },
    { at: 0.06, freq: 493.88, dur: 0.085, gain: 0.18, kind: 'marimba' },
    { at: 0.12, freq: 587.33, dur: 0.1, gain: 0.18, kind: 'soft' },
  ],
  // Bright, joyful ascending chimes for a correct answer (~460 ms)
  correct: [
    { at: 0, freq: 523.25, dur: 0.16, gain: 0.34, kind: 'marimba' },
    { at: 0.085, freq: 659.25, dur: 0.18, gain: 0.36, kind: 'marimba' },
    { at: 0.17, freq: 783.99, dur: 0.22, gain: 0.38, kind: 'bell' },
    { at: 0.26, freq: 1046.5, dur: 0.32, gain: 0.34, kind: 'bell' },
  ],
  // Soft, friendly, non-punitive gentle dip for an incorrect answer (~370 ms)
  wrong: [
    { at: 0, freq: 349.23, endFreq: 329.63, dur: 0.16, gain: 0.28, kind: 'soft' },
    { at: 0.15, freq: 293.66, endFreq: 261.63, dur: 0.22, gain: 0.26, kind: 'soft' },
  ],
  // Satisfying short musical sequence when completing a word or exercise (~680 ms)
  wordComplete: [
    { at: 0, freq: 523.25, dur: 0.15, gain: 0.32, kind: 'marimba' },
    { at: 0.09, freq: 587.33, dur: 0.15, gain: 0.33, kind: 'marimba' },
    { at: 0.18, freq: 659.25, dur: 0.16, gain: 0.35, kind: 'marimba' },
    { at: 0.27, freq: 783.99, dur: 0.2, gain: 0.38, kind: 'bell' },
    { at: 0.38, freq: 1046.5, dur: 0.34, gain: 0.36, kind: 'bell' },
  ],
  // Magical sparkling arpeggio for unlocking an achievement/reward (~920 ms)
  unlock: [
    { at: 0, freq: 587.33, dur: 0.2, gain: 0.3, kind: 'bell' },
    { at: 0.09, freq: 783.99, dur: 0.22, gain: 0.32, kind: 'bell' },
    { at: 0.18, freq: 987.77, dur: 0.24, gain: 0.34, kind: 'bell' },
    { at: 0.28, freq: 1174.66, dur: 0.28, gain: 0.34, kind: 'bell' },
    { at: 0.4, freq: 1567.98, dur: 0.48, gain: 0.3, kind: 'bell' },
    { at: 0.4, freq: 1174.66, dur: 0.46, gain: 0.22, kind: 'marimba' },
  ],
  // Special joyful celebration fanfare for completing a level / hatching (~1.35 s)
  levelComplete: [
    { at: 0, freq: 523.25, dur: 0.16, gain: 0.36, kind: 'marimba' },
    { at: 0.11, freq: 659.25, dur: 0.16, gain: 0.36, kind: 'marimba' },
    { at: 0.22, freq: 783.99, dur: 0.18, gain: 0.38, kind: 'marimba' },
    { at: 0.35, freq: 1046.5, dur: 0.22, gain: 0.4, kind: 'bell' },
    { at: 0.5, freq: 783.99, dur: 0.16, gain: 0.34, kind: 'marimba' },
    { at: 0.64, freq: 1046.5, dur: 0.62, gain: 0.4, kind: 'bell' },
    { at: 0.64, freq: 1318.51, dur: 0.62, gain: 0.3, kind: 'bell' },
    { at: 0.64, freq: 1567.98, dur: 0.66, gain: 0.26, kind: 'bell' },
  ],
}

class SfxManager {
  private prefs: AudioPrefs = loadPrefs()
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private masterFilter: BiquadFilterNode | null = null
  private unlocked = false
  private listeners = new Set<() => void>()
  private lastPlayedAt: Partial<Record<SfxName, number>> = {}
  private activeVoice: { gain: GainNode; priority: Priority; endsAt: number } | null = null

  constructor() {
    if (typeof window !== 'undefined') {
      const unlockOnce = () => {
        this.unlock()
        if (this.unlocked) {
          window.removeEventListener('pointerdown', unlockOnce, true)
          window.removeEventListener('touchstart', unlockOnce, true)
          window.removeEventListener('keydown', unlockOnce, true)
        }
      }
      window.addEventListener('pointerdown', unlockOnce, { capture: true, passive: true })
      window.addEventListener('touchstart', unlockOnce, { capture: true, passive: true })
      window.addEventListener('keydown', unlockOnce, { capture: true, passive: true })
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      this.ctx = new AudioCtx()
      this.masterFilter = this.ctx.createBiquadFilter()
      this.masterFilter.type = 'lowpass'
      this.masterFilter.frequency.value = 4200
      this.masterFilter.Q.value = 0.7

      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.value = this.prefs.enabled ? this.prefs.volume : 0

      this.masterFilter.connect(this.masterGain)
      this.masterGain.connect(this.ctx.destination)
    }
    return this.ctx
  }

  unlock() {
    const ctx = this.ensureContext()
    if (!ctx) return
    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        this.unlocked = true
      }).catch(() => {})
    } else if (ctx.state === 'running') {
      this.unlocked = true
    }
  }

  getPrefs(): AudioPrefs {
    return this.prefs
  }

  setEnabled(enabled: boolean) {
    if (this.prefs.enabled === enabled) return
    this.prefs = { ...this.prefs, enabled }
    persistPrefs(this.prefs)
    this.syncMasterGain()
    this.emit()
  }

  setVolume(volume: number) {
    const next = clampVolume(volume)
    if (this.prefs.volume === next) return
    this.prefs = { ...this.prefs, volume: next }
    persistPrefs(this.prefs)
    this.syncMasterGain()
    this.emit()
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }

  private syncMasterGain() {
    if (!this.ctx || !this.masterGain) return
    const now = this.ctx.currentTime
    const target = this.prefs.enabled ? this.prefs.volume : 0
    this.masterGain.gain.cancelScheduledValues(now)
    this.masterGain.gain.setTargetAtTime(target, now, 0.015)
  }

  play(name: SfxName) {
    if (!this.prefs.enabled || this.prefs.volume <= 0) return

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now()
    const prevAt = this.lastPlayedAt[name] ?? 0
    if (nowMs - prevAt < DEBOUNCE_MS[name]) return

    const ctx = this.ensureContext()
    if (!ctx || !this.masterFilter) return

    // Respect browser autoplay policy: if still suspended and not unlocked, attempt resume gently
    if (ctx.state === 'suspended') {
      if (!this.unlocked) {
        void ctx.resume().then(() => {
          this.unlocked = true
        }).catch(() => {})
        return
      }
      void ctx.resume().catch(() => {})
    }

    const priority = PRIORITY[name]
    const now = ctx.currentTime

    // Concurrency control: never overlap simultaneously.
    // Lower-priority UI clicks yield to an ongoing celebration.
    if (this.activeVoice && now < this.activeVoice.endsAt) {
      if (priority < this.activeVoice.priority) {
        return
      }
      // Smoothly fade out the previous voice in 15ms to avoid audio clicks
      try {
        this.activeVoice.gain.gain.cancelScheduledValues(now)
        this.activeVoice.gain.gain.setValueAtTime(Math.max(0.0001, this.activeVoice.gain.gain.value), now)
        this.activeVoice.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.015)
      } catch {
        // Ignore already-stopped nodes
      }
    }

    this.lastPlayedAt[name] = nowMs

    const recipe = RECIPES[name]
    const voiceGain = ctx.createGain()
    voiceGain.gain.setValueAtTime(1, now)
    voiceGain.connect(this.masterFilter)

    let maxEnd = now
    for (const note of recipe) {
      const t0 = now + note.at
      const tEnd = t0 + note.dur
      if (tEnd > maxEnd) maxEnd = tEnd
      this.scheduleNote(ctx, voiceGain, note, t0)
    }

    this.activeVoice = { gain: voiceGain, priority, endsAt: maxEnd }

    // Disconnect the voice bus cleanly after playback completes
    const cleanupMs = Math.ceil((maxEnd - now + 0.08) * 1000)
    window.setTimeout(() => {
      try {
        voiceGain.disconnect()
      } catch {
        // Ignore disconnect errors
      }
      if (this.activeVoice?.gain === voiceGain) {
        this.activeVoice = null
      }
    }, cleanupMs)
  }

  private scheduleNote(ctx: AudioContext, dest: GainNode, note: NoteSpec, t0: number) {
    const tEnd = t0 + note.dur
    const osc = ctx.createOscillator()
    const env = ctx.createGain()

    osc.type = note.kind === 'marimba' ? 'triangle' : 'sine'
    osc.frequency.setValueAtTime(note.freq, t0)
    if (note.endFreq && note.endFreq !== note.freq) {
      osc.frequency.exponentialRampToValueAtTime(note.endFreq, tEnd)
    }

    const attack = note.kind === 'pop' ? 0.006 : note.kind === 'soft' ? 0.016 : 0.01
    env.gain.setValueAtTime(0.0001, t0)
    env.gain.linearRampToValueAtTime(note.gain, t0 + attack)
    env.gain.exponentialRampToValueAtTime(0.0001, tEnd)

    osc.connect(env)
    env.connect(dest)
    osc.start(t0)
    osc.stop(tEnd + 0.02)

    // Warm harmonic overtone for marimba and bell voices
    if (note.kind === 'bell' || note.kind === 'marimba') {
      const overtone = ctx.createOscillator()
      const oEnv = ctx.createGain()
      overtone.type = 'sine'
      overtone.frequency.setValueAtTime(note.freq * (note.kind === 'bell' ? 2.0 : 3.0), t0)
      const oDur = note.dur * (note.kind === 'bell' ? 0.72 : 0.35)
      oEnv.gain.setValueAtTime(0.0001, t0)
      oEnv.gain.linearRampToValueAtTime(note.gain * (note.kind === 'bell' ? 0.24 : 0.14), t0 + 0.008)
      oEnv.gain.exponentialRampToValueAtTime(0.0001, t0 + oDur)
      overtone.connect(oEnv)
      oEnv.connect(dest)
      overtone.start(t0)
      overtone.stop(t0 + oDur + 0.02)
    }
  }
}

export const sfx = new SfxManager()
