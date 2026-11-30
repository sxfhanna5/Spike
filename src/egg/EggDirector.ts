import { MODULES, TOTAL_CASILLAS, moduleOf, type ModuleId } from '../game/data'
import { activeCasilla, boxControls, isPaused, isPlay, type GameState, type ResponseSource } from '../game/engine'
import type { EggButton, EggDevice } from './types'

const ROLE_COLOR = { papa: '#45C1FF', nino: '#FF8001' } as const
const MASTER_COLOR = '#E7B3FF'

const moduleOfState = (s: GameState): ModuleId => moduleOf(activeCasilla(s.done)).id
const moduleColorFor = (s: GameState) => MODULES[moduleOfState(s)].color

/** Circular progress of the current module, 0..12 LEDs. Only shown while the map is visible. */
export const moduleProgressLeds = (done: number) => {
  if (done >= TOTAL_CASILLAS) return 12
  const m = moduleOf(activeCasilla(done))
  const completed = Math.max(0, Math.min(m.challenges.length, done - m.first + 1))
  return Math.round((completed / m.challenges.length) * 12)
}

/**
 * Base ring for the current screen:
 * - map: progress bar of the current module (0..12)
 * - reto: all 12 LEDs in the active turn colour (parent blue / child orange)
 * - Modo maestro: all 12 LEDs in light purple
 * - other screens: off
 */
export const eggRingFor = (s: GameState) => {
  if (s.screen === 'map') return { heat: moduleProgressLeds(s.done), color: moduleColorFor(s) }
  if (s.screen === 'sign' || s.screen === 'guess' || s.screen === 'write') {
    return { heat: 12, color: ROLE_COLOR[s.facing] }
  }
  if (s.screen === 'master') return { heat: 12, color: MASTER_COLOR }
  return { heat: 0, color: moduleColorFor(s) }
}

/**
 * Turns game-state transitions into egg commands. The base ring is always the last
 * H:/C: pair sent; transient effects (celebrations, hatch, pause) are layered on top.
 */
export class EggDirector {
  private offs: Array<() => void> = []
  private last: GameState | null = null
  private lastColor = ''
  private lastHeat = -1
  private lastInput: boolean | null = null
  private lastPaused = false

  constructor(
    private readonly egg: EggDevice,
    private readonly onButton: (button: EggButton, source: ResponseSource) => void,
  ) {}

  start() {
    this.offs.push(
      this.egg.onButton((button) => this.onButton(button, this.egg.source === 'virtual' ? 'virtual' : 'physical')),
    )
    if (this.egg.onEffectEnd) this.offs.push(this.egg.onEffectEnd((effect) => this.onEffectEnd(effect)))
    return () => this.stop()
  }

  stop() {
    this.offs.forEach((off) => off())
    this.offs = []
  }

  update(s: GameState) {
    const previous = this.last
    this.last = s
    const wasConnected = previous?.connected ?? false

    if (!s.connected) {
      if (wasConnected) {
        this.egg.stopEffect?.()
        this.egg.setInput?.(false)
      }
      this.lastInput = null
      this.lastPaused = isPaused(s)
      return
    }

    const base = eggRingFor(s)
    const paused = isPaused(s)

    if (!wasConnected) {
      this.lastColor = base.color
      this.lastHeat = base.heat
      this.lastInput = null
      this.lastPaused = paused
      this.egg.setColor(base.color)
      this.egg.setHeat(base.heat)
      this.egg.play('CONNECT')
      return
    }

    const screenChanged = s.screen !== previous?.screen
    const fxChanged = s.fx.key !== previous?.fx.key

    // Leaving a screen clears any held effect (e.g. HATCH) before applying the new base.
    if (screenChanged) this.egg.stopEffect?.()

    if (screenChanged || fxChanged) {
      if (s.screen === 'good') {
        if (s.teacherPhase === 'learned') this.egg.play('LEARNED')
        else this.egg.play('RAINBOW')
      } else if (s.screen === 'almost') {
        this.egg.play('CASI')
      } else if (s.screen === 'hatch') {
        this.egg.play('HATCH')
      } else if (s.screen === 'map' && s.fx.mode === 'levelup') {
        this.egg.play('RAINBOW')
      } else if (s.screen === 'map' && s.fx.mode === 'final') {
        this.egg.play('FINAL')
      }
    }

    if (base.color !== this.lastColor) {
      this.egg.setColor(base.color)
      this.lastColor = base.color
    }

    if (base.heat !== this.lastHeat) {
      this.egg.setHeat(base.heat)
      this.lastHeat = base.heat
    }

    if (paused && !this.lastPaused) {
      this.egg.stopEffect?.()
      this.egg.setInput?.(false)
    } else if (!paused && this.lastPaused) {
      this.egg.setHeat(base.heat)
      this.lastHeat = base.heat
    }
    this.lastPaused = paused

    const controls = boxControls(s)
    const input = s.connected && isPlay(s) && !paused && !s.intro && !s.overlay && (controls.colors || controls.help)
    if (input !== this.lastInput) {
      this.egg.setInput?.(input)
      this.lastInput = input
    }
  }

  private onEffectEnd(effect: string) {
    if (!this.last?.connected) return
    if (effect === 'HATCH') {
      const base = eggRingFor(this.last)
      this.egg.setColor(base.color)
      this.egg.setHeat(base.heat)
      this.lastColor = base.color
      this.lastHeat = base.heat
    }
  }
}
