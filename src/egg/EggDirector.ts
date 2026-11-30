import { MODULES, TOTAL_CASILLAS, moduleOf, type ModuleId } from '../game/data'
import { activeCasilla, boxControls, isPaused, isPlay, type GameState, type ResponseSource } from '../game/engine'
import type { EggButton, EggDevice, EggScene } from './types'

const nextModuleColor = (level: ModuleId) => (level < 5 ? MODULES[(level + 1) as ModuleId].color : MODULES[level].color)

/** What the ring shows by default across every screen:
 * - master mode = #E7B3FF
 * - kid screens & turns = #FF8001
 * - parent screens & turns = #45C1FF
 * - map, progress, album & default = progress bar & current module color
 */
export const sceneFor = (s: GameState): EggScene => {
  if (s.screen === 'master' || s.intro?.kind === 'teacher') return 'MASTER'
  if (s.screen === 'map' || s.screen === 'good' || s.screen === 'hatch' || s.screen === 'album') return 'MAP'
  if (s.screen === 'tutorialKid') return 'KID'
  if (s.screen === 'tutorialParent') return 'PARENT'
  if (isPlay(s)) return (s.intro?.who ?? s.facing) === 'papa' ? 'PARENT' : 'KID'
  if (s.screen === 'profile') return (s.intro?.who ?? s.facing) === 'papa' ? 'PARENT' : 'KID'
  if (s.screen === 'debug' || s.screen === 'investigator') return 'PARENT'
  // 'connect', etc.
  return 'MAP'
}

export const eggColorFor = (s: GameState) => {
  const scene = sceneFor(s)
  if (scene === 'MASTER') return '#E7B3FF'
  if (scene === 'KID') return '#FF8001'
  if (scene === 'PARENT') return '#45C1FF'
  const module = s.inLevel || s.fx.mode === 'hatch' || s.fx.mode === 'levelup' ? s.level : moduleOf(activeCasilla(s.done)).id
  return MODULES[module].color
}

/** LEDs (0..12) of the progress bar: share of the current module that is completed. Only shown on the map. */
export const ringProgress = (s: GameState) => {
  if (s.screen === 'hatch' || s.done >= TOTAL_CASILLAS) return 12
  const m = s.screen === 'good' ? moduleOf(s.casilla) : moduleOf(s.done + 1)
  const size = m.last - m.first + 1
  const completed = Math.max(0, Math.min(size, s.done - (m.first - 1)))
  return Math.round((completed / size) * 12)
}

const turnKeyOf = (s: GameState) =>
  s.intro?.kind === 'turn'
    ? `${s.intro.who}|${s.idx}|${s.screen}|${s.write.stage}|${s.teacherPhase}|${s.teacherLoops}`
    : ''

/**
 * Turns game-state transitions into egg commands. It owns the order that the box expects:
 * heat before OK, LEARNED before heat, colour before LEVELUP, and INP/FX:IDLE around pauses.
 */
export class EggDirector {
  private offs: Array<() => void> = []
  private last: GameState | null = null
  private lastColor = ''
  private lastHeat = -1
  private lastTurnKey = ''
  private lastInput: boolean | null = null
  private lastPaused = false
  private lastScene: EggScene | null = null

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
        this.egg.setScene?.('OFF')
      }
      this.lastInput = null
      this.lastScene = null
      this.lastTurnKey = ''
      this.lastPaused = isPaused(s)
      return
    }

    let color = eggColorFor(s)
    const heat = ringProgress(s)
    const scene = sceneFor(s)
    const paused = isPaused(s)

    if (!wasConnected) {
      this.lastColor = color
      this.lastHeat = heat
      this.lastTurnKey = turnKeyOf(s)
      this.lastInput = null
      this.lastPaused = paused
      this.lastScene = scene
      this.egg.setScene?.(scene)
      this.egg.setColor(color)
      this.egg.setHeat(heat)
      this.egg.play('CONNECT')
      return
    }

    if (scene !== this.lastScene) {
      if (this.lastScene === 'MASTER' && scene !== 'MASTER') {
        this.egg.stopEffect?.()
      }
      this.egg.setScene?.(scene)
      if (scene === 'MASTER') {
        this.egg.play('TEACH')
      }
      this.lastScene = scene
    }

    const turnKey = turnKeyOf(s)
    const screenChanged = s.screen !== previous?.screen
    const fxChanged = s.fx.key !== previous?.fx.key
    const eventChanged = screenChanged || fxChanged

    if (turnKey && turnKey !== this.lastTurnKey) {
      this.egg.setInput?.(false)
      this.egg.play(s.intro?.who === 'nino' ? 'TURN_N' : 'TURN_P')
    } else if (!turnKey && this.lastTurnKey) {
      this.egg.setInput?.(true)
      this.egg.setHeat(heat)
      this.lastHeat = heat
    }
    this.lastTurnKey = turnKey

    if (eventChanged) {
      if (s.screen === 'good') {
        // reto completed (guessed or learned in master mode): rainbow, then the bar with the new LED
        this.egg.setHeat(heat)
        this.egg.play('RAINBOW')
        this.lastHeat = heat
      } else if (s.screen === 'almost') {
        this.egg.play('CASI')
      } else if (s.screen === 'master') {
        this.egg.play('TEACH')
      } else if (s.screen === 'hatch') {
        this.egg.setHeat(heat)
        this.egg.play('HATCH')
        this.lastHeat = heat
      } else if (s.screen === 'map' && s.fx.mode === 'levelup') {
        color = nextModuleColor(s.level)
        this.egg.setColor(color)
        this.lastColor = color
        this.egg.play('LEVELUP')
      } else if (s.screen === 'map' && s.fx.mode === 'final') {
        this.egg.play('FINAL')
      }
    }

    if (color !== this.lastColor) {
      this.egg.setColor(color)
      this.lastColor = color
    }

    if (heat !== this.lastHeat && s.screen !== 'good' && s.screen !== 'hatch') {
      this.egg.setHeat(heat)
      this.lastHeat = heat
    }

    if (paused && !this.lastPaused) {
      this.egg.stopEffect?.()
      this.egg.setInput?.(false)
    } else if (!paused && this.lastPaused) {
      this.egg.setHeat(heat)
      this.lastHeat = heat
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
    if (effect === 'LEVELUP') {
      const color = nextModuleColor(this.last.level)
      this.egg.setColor(color)
      this.egg.setHeat(0)
      this.lastColor = color
      this.lastHeat = 0
    } else if (effect === 'HATCH') {
      this.egg.setHeat(0)
      this.lastHeat = 0
    }
  }
}
