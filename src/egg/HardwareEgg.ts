import { CODE_BUTTON, type EffectName, type EggButton, type EggDevice, type EggScene } from './types'
import { errorMessage, type EggTransport } from './transport'

/** Max commands per second sent to the egg. */
const MAX_PER_SECOND = 10
/** The egg sends HB about every 2 s: more than 6 s of silence = the link is lost. */
const HEARTBEAT_TIMEOUT = 6000
const PRESS_GAP = 250
const PRESS_WINDOW = 1000
const MAX_PRESS_FLASHES = 3

/**
 * Protocol adapter for the real egg. It owns the command queue, heartbeat, handshake and
 * button/effect events; the bytes travel through an EggTransport (USB, BLE NUS or bridge).
 */
export class HardwareEgg implements EggDevice {
  readonly source = 'physical' as const
  connected = false
  lastError = ''
  ready = false

  private queue: string[] = []
  private pump = 0
  private lastSendAt = 0
  private watchdog = 0
  private pingTimer = 0
  private readyTimer = 0
  private lastRx = 0
  private heat = 0
  private color = '#FF8001'
  private lastHeatSent: number | null = null
  private lastColorSent: string | null = null
  private lastInput: boolean | null = null
  private lastScene: EggScene | null = null
  private scene: EggScene = 'MAP'
  private lastPressAt = 0
  private pressTimes: number[] = []
  private lineCbs = new Set<(line: string) => void>()
  private sendCbs = new Set<(line: string) => void>()
  private btnCbs = new Set<(button: EggButton) => void>()
  private connCbs = new Set<(connected: boolean) => void>()
  private effectEndCbs = new Set<(effect: string) => void>()

  constructor(readonly transport: EggTransport) {
    transport.onLine((line) => this.handleLine(line))
    transport.onConnectionChange((connected) => {
      if (connected) this.beginSession()
      else this.endSession()
    })
  }

  get transportName() {
    return this.transport.name
  }

  async connect() {
    try {
      await this.transport.connect()
    } catch (error) {
      this.lastError = errorMessage(error)
      throw error
    }
  }

  async disconnect() {
    window.clearInterval(this.watchdog)
    window.clearInterval(this.pingTimer)
    window.clearTimeout(this.readyTimer)
    this.queue = []
    window.clearInterval(this.pump)
    this.pump = 0
    await this.transport.disconnect()
    this.setConnected(false)
  }

  setHeat(leds: number) {
    const n = Math.max(0, Math.min(12, Math.round(leds)))
    this.heat = n
    if (this.lastHeatSent === n) return
    this.enqueue(`H:${n}`)
  }

  setColor(hex: string) {
    const normalized = hex.replace('#', '').toUpperCase()
    this.color = `#${normalized}`
    if (this.lastColorSent === normalized) return
    this.enqueue(`C:${normalized}`)
  }

  play(effect: EffectName) {
    if (effect === 'PRESS') {
      const now = performance.now()
      this.pressTimes = this.pressTimes.filter((at) => now - at < PRESS_WINDOW)
      if (this.pressTimes.length >= MAX_PRESS_FLASHES) return
      this.pressTimes.push(now)
    }
    this.enqueue(`FX:${effect}`)
  }

  setInput(enabled: boolean) {
    if (this.lastInput === enabled) return
    this.lastInput = enabled
    this.enqueue(`INP:${enabled ? 1 : 0}`)
  }

  setScene(scene: EggScene) {
    this.scene = scene
    if (this.lastScene === scene) return
    this.enqueue(`SC:${scene}`)
  }

  stopEffect() {
    this.enqueue('FX:IDLE')
  }

  sendCommand(line: string) {
    this.enqueue(line)
  }

  onButton(cb: (button: EggButton) => void) {
    this.btnCbs.add(cb)
    return () => void this.btnCbs.delete(cb)
  }

  onConnectionChange(cb: (connected: boolean) => void) {
    this.connCbs.add(cb)
    return () => void this.connCbs.delete(cb)
  }

  onEffectEnd(cb: (effect: string) => void) {
    this.effectEndCbs.add(cb)
    return () => void this.effectEndCbs.delete(cb)
  }

  onLine(cb: (line: string) => void) {
    this.lineCbs.add(cb)
    return () => void this.lineCbs.delete(cb)
  }

  onSend(cb: (line: string) => void) {
    this.sendCbs.add(cb)
    return () => void this.sendCbs.delete(cb)
  }

  private beginSession() {
    this.lastError = ''
    this.ready = false
    this.lastRx = performance.now()
    this.queue = []
    this.lastHeatSent = null
    this.lastColorSent = null
    this.lastInput = null
    this.lastScene = null
    this.setConnected(true)
    this.startTimers()
    // Handshake: the box may answer HELLO:1.0/VER/ST. The 1.5 s fallback keeps older
    // BLE firmware working, because it ignores unknown commands and never answers HELLO.
    this.enqueue('HELLO?')
    this.enqueue('VER')
    this.enqueue('ST')
    this.enqueue('MODE:GAME')
    this.enqueue('P:1')
    this.enqueue('INP:0')
    window.clearTimeout(this.readyTimer)
    this.readyTimer = window.setTimeout(() => {
      this.ready = true
    }, 1500)
  }

  private endSession() {
    this.ready = false
    this.queue = []
    this.lastHeatSent = null
    this.lastColorSent = null
    this.lastInput = null
    this.lastScene = null
    window.clearInterval(this.watchdog)
    window.clearInterval(this.pingTimer)
    window.clearTimeout(this.readyTimer)
    window.clearInterval(this.pump)
    this.pump = 0
    this.setConnected(false)
  }

  private startTimers() {
    window.clearInterval(this.watchdog)
    this.watchdog = window.setInterval(() => {
      if (!this.connected) return
      if (performance.now() - this.lastRx > HEARTBEAT_TIMEOUT) {
        this.lastError = 'El huevo dejó de responder (sin HB durante 6 s).'
        void this.transport.disconnect()
        this.endSession()
      }
    }, 1000)
    window.clearInterval(this.pingTimer)
    this.pingTimer = window.setInterval(() => {
      if (this.connected) this.enqueue('PING')
    }, 4000)
  }

  private handleLine(line: string) {
    this.lastRx = performance.now()
    this.lineCbs.forEach((cb) => cb(line))

    if (line === 'HB' || line === 'PONG') return
    if (line.startsWith('HELLO')) {
      this.ready = true
      window.clearTimeout(this.readyTimer)
      return
    }
    if (line.startsWith('B:')) {
      const button = CODE_BUTTON[line.slice(2).trim()]
      if (button) this.emitButton(button)
      return
    }
    if (line.startsWith('FXEND:')) {
      const effect = line.slice(6).trim()
      this.effectEndCbs.forEach((cb) => cb(effect))
      return
    }
    if (line.startsWith('ST:')) return
    if (line.startsWith('ERR:')) this.lastError = `La caja rechazó ${line.slice(4).trim()}.`
  }

  private emitButton(button: EggButton) {
    const now = performance.now()
    if (now - this.lastPressAt < PRESS_GAP) return
    this.lastPressAt = now
    this.btnCbs.forEach((cb) => cb(button))
  }

  private enqueue(message: string) {
    if (!this.connected) return
    this.queue.push(message)
    if (!this.pump) {
      this.flush()
      this.pump = window.setInterval(() => this.flush(), 1000 / MAX_PER_SECOND)
    }
  }

  private flush() {
    if (!this.connected) {
      window.clearInterval(this.pump)
      this.pump = 0
      return
    }
    const message = this.queue.shift()
    if (message === undefined) {
      window.clearInterval(this.pump)
      this.pump = 0
      return
    }
    const now = performance.now()
    const wait = Math.max(0, 1000 / MAX_PER_SECOND - (now - this.lastSendAt))
    if (wait > 0) {
      this.queue.unshift(message)
      return
    }
    this.lastSendAt = now
    this.sendCbs.forEach((cb) => cb(message))
    if (message.startsWith('H:')) this.lastHeatSent = Number(message.slice(2))
    if (message.startsWith('C:')) this.lastColorSent = message.slice(2)
    if (message.startsWith('INP:')) this.lastInput = message.slice(4) === '1'
    if (message.startsWith('SC:')) this.lastScene = message.slice(3) as EggScene
    Promise.resolve(this.transport.sendLine(message)).catch((error) => {
      this.lastError = errorMessage(error)
    })
  }

  private setConnected(connected: boolean) {
    if (connected === this.connected) return
    this.connected = connected
    this.connCbs.forEach((cb) => cb(connected))
  }
}
