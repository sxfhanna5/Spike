import { BleTransport } from './BleTransport'
import { BridgeTransport } from './BridgeTransport'
import { HardwareEgg } from './HardwareEgg'
import { SerialTransport } from './SerialTransport'
import { VirtualEgg } from './VirtualEgg'
import type { EggButton, EggDevice, EggScene, EffectName, TransportKind } from './types'

export interface TransportOption {
  kind: TransportKind
  label: string
  detail: string
  supported: boolean
  reason?: string
}

export type EggLogDirection = 'in' | 'out' | 'sys'
export interface EggLogEntry {
  at: number
  dir: EggLogDirection
  line: string
}

const KIND_KEY = 'spike-egg-transport'
const BRIDGE_KEY = 'spike-egg-bridge-url'
const DEFAULT_BRIDGE_URL = 'ws://localhost:8765'
const VALID_KINDS: TransportKind[] = ['serial', 'ble', 'bridge', 'virtual']

function isDemo() {
  if (typeof window === 'undefined') return false
  const params = new URLSearchParams(window.location.search)
  return params.get('demo') === '1' || params.get('virtual') === '1' || params.get('egg') === 'virtual'
}

function storedKind(): TransportKind | null {
  try {
    const value = window.localStorage.getItem(KIND_KEY)
    // Ignorar modos guardados serial o bridge por especificacion
    if (value === 'serial' || value === 'bridge') {
      return null
    }
    return VALID_KINDS.includes(value as TransportKind) ? (value as TransportKind) : null
  } catch {
    return null
  }
}

function storedBridgeUrl() {
  try {
    return window.localStorage.getItem(BRIDGE_KEY) || (import.meta.env.VITE_EGG_BRIDGE_URL as string | undefined) || DEFAULT_BRIDGE_URL
  } catch {
    return (import.meta.env.VITE_EGG_BRIDGE_URL as string | undefined) || DEFAULT_BRIDGE_URL
  }
}

export function transportOptions(): TransportOption[] {
  const serial = SerialTransport.supported()
  const ble = BleTransport.supported()
  const bridge = BridgeTransport.supported()
  return [
    {
      kind: 'serial',
      label: 'USB Serial',
      detail: 'Cable USB, 115200 baudios. La opción más estable.',
      supported: serial,
      reason: serial ? undefined : 'Este navegador no tiene Web Serial.',
    },
    {
      kind: 'ble',
      label: 'Bluetooth BLE',
      detail: 'Solo firmware BLE NUS. El SPP clásico no aparece en Web Bluetooth.',
      supported: ble,
      reason: ble ? undefined : 'Este navegador no tiene Web Bluetooth.',
    },
    {
      kind: 'bridge',
      label: 'Puente SPP',
      detail: 'Bluetooth clásico mediante un pequeño puente WebSocket local.',
      supported: bridge,
      reason: bridge ? undefined : 'Este navegador no tiene WebSocket.',
    },
    {
      kind: 'virtual',
      label: 'Simulador',
      detail: 'Solo depuración: no usa hardware.',
      supported: true,
    },
  ]
}

export function isBluetoothSupported(): boolean {
  return BleTransport.supported()
}

export const virtualEgg = new VirtualEgg()

/**
 * Selects the active transport and forwards its events. The rest of the app keeps talking to
 * `egg` as before; only the connection screen and the debug screen change the transport.
 */
class EggManager implements EggDevice {
  private kind: TransportKind
  private bridgeUrl: string
  private device: EggDevice
  private virtual = virtualEgg
  private offs: Array<() => void> = []
  private btnCbs = new Set<(button: EggButton) => void>()
  private connCbs = new Set<(connected: boolean) => void>()
  private effectEndCbs = new Set<(effect: string) => void>()
  private logCbs = new Set<(entry: EggLogEntry) => void>()
  private logs: EggLogEntry[] = []

  constructor() {
    const saved = storedKind()
    const demo = isDemo()
    // BLE es el unico modo visible y el modo predeterminado
    this.kind = demo ? 'virtual' : (saved ?? 'ble')
    this.bridgeUrl = storedBridgeUrl()
    this.device = this.createDevice()
    this.bind()
  }

  get connected() {
    return this.device.connected
  }

  get source() {
    return this.device.source
  }

  get transportName() {
    return this.device.transportName ?? this.kind
  }

  get lastError() {
    return (this.device as EggDevice & { lastError?: string }).lastError ?? ''
  }

  get activeKind() {
    return this.kind
  }

  get bridgeUrlValue() {
    return this.bridgeUrl
  }

  connect() {
    this.log('sys', `Conectando por ${this.transportName}`)
    return this.device.connect()
  }

  disconnect() {
    this.log('sys', 'Desconectando huevo')
    return this.device.disconnect()
  }

  setHeat(leds: number) {
    this.device.setHeat(leds)
  }

  setColor(hex: string) {
    this.device.setColor(hex)
  }

  play(effect: EffectName) {
    this.device.play(effect)
  }

  setInput(enabled: boolean) {
    this.device.setInput?.(enabled)
  }

  setScene(scene: EggScene) {
    this.device.setScene?.(scene)
  }

  stopEffect() {
    this.device.stopEffect?.()
  }

  sendCommand(line: string) {
    if (this.device.sendCommand) this.device.sendCommand(line)
    else this.log('sys', `El transporte ${this.transportName} no permite comandos manuales.`)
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
    return this.addLogListener(cb, 'in')
  }

  onSend(cb: (line: string) => void) {
    return this.addLogListener(cb, 'out')
  }

  onLog(cb: (entry: EggLogEntry) => void) {
    this.logCbs.add(cb)
    return () => void this.logCbs.delete(cb)
  }

  getLog() {
    return [...this.logs]
  }

  clearLog() {
    this.logs = []
    this.logCbs.forEach((cb) => cb({ at: Date.now(), dir: 'sys', line: '---' }))
  }

  setKind(kind: TransportKind, fromDebug = false) {
    const targetKind = (!fromDebug && (kind === 'serial' || kind === 'bridge')) ? 'ble' : kind
    if (targetKind === this.kind) return
    if (this.connected) void this.device.disconnect()
    this.unbind()
    this.kind = targetKind
    this.device = this.createDevice()
    this.bind()
    try {
      if (fromDebug || targetKind === 'ble') {
        window.localStorage.setItem(KIND_KEY, targetKind)
      }
    } catch {
      /* private mode */
    }
    this.log('sys', `Transporte: ${this.transportName}`)
    this.connCbs.forEach((cb) => cb(false))
  }

  setBridgeUrl(url: string) {
    this.bridgeUrl = url.trim() || DEFAULT_BRIDGE_URL
    try {
      window.localStorage.setItem(BRIDGE_KEY, this.bridgeUrl)
    } catch {
      /* private mode */
    }
    if (this.kind === 'bridge') {
      this.unbind()
      this.device = this.createDevice()
      this.bind()
      this.connCbs.forEach((cb) => cb(false))
    }
  }

  private createDevice(): EggDevice {
    if (this.kind === 'virtual') return this.virtual
    if (this.kind === 'serial') return new HardwareEgg(new SerialTransport())
    if (this.kind === 'ble') return new HardwareEgg(new BleTransport())
    return new HardwareEgg(new BridgeTransport(this.bridgeUrl))
  }

  private bind() {
    this.offs.push(
      this.device.onButton((button) => this.btnCbs.forEach((cb) => cb(button))),
      this.device.onConnectionChange((connected) => {
        this.log('sys', connected ? `Conectado: ${this.transportName}` : 'Sin conexión')
        this.connCbs.forEach((cb) => cb(connected))
      }),
    )
    const offLine = this.device.onLine?.((line) => this.log('in', line))
    if (offLine) this.offs.push(offLine)
    const offSend = this.device.onSend?.((line) => this.log('out', line))
    if (offSend) this.offs.push(offSend)
    const offEffect = this.device.onEffectEnd?.((effect) => this.effectEndCbs.forEach((cb) => cb(effect)))
    if (offEffect) this.offs.push(offEffect)
  }

  private unbind() {
    this.offs.forEach((off) => off())
    this.offs = []
  }

  private addLogListener(cb: (line: string) => void, dir: EggLogDirection) {
    return this.onLog((entry) => {
      if (entry.dir === dir) cb(entry.line)
    })
  }

  private log(dir: EggLogDirection, line: string) {
    const entry = { at: Date.now(), dir, line }
    this.logs = [...this.logs.slice(-199), entry]
    this.logCbs.forEach((cb) => cb(entry))
  }
}

export const eggManager = new EggManager()
export const egg: EggDevice = eggManager
export { DEFAULT_BRIDGE_URL }
