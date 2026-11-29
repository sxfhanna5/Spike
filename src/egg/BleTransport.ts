import { LineSplitter, TransportError, type EggTransport } from './transport'

/* Nordic UART service: the app writes on RX (...0002...) and the egg notifies on TX (...0003...). */
const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 10000]

// Web Bluetooth is not in the TypeScript DOM lib.
/* eslint-disable @typescript-eslint/no-explicit-any */
type BtDevice = any
type BtChar = any

/** BLE NUS transport. It cannot see classic SPP devices such as "DinoAmber_ESP32". */
export class BleTransport implements EggTransport {
  readonly kind = 'ble' as const
  readonly name = 'Bluetooth BLE (NUS)'
  connected = false
  lastError = ''

  private device: BtDevice = null
  private rx: BtChar = null
  private tx: BtChar = null
  private wantConnected = false
  private attempt = 0
  private reconnectTimer = 0
  private splitter = new LineSplitter()
  private lineCbs = new Set<(line: string) => void>()
  private connCbs = new Set<(connected: boolean) => void>()

  static supported() {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator
  }

  async connect() {
    const bt = (navigator as any).bluetooth
    if (!bt) {
      throw new TransportError(
        'unsupported',
        'Este navegador no tiene Web Bluetooth. Usa Chrome/Edge en computadora o el puente Bluetooth.',
      )
    }
    this.wantConnected = true
    try {
      if (!this.device) {
        this.device = await bt.requestDevice({ filters: [{ services: [NUS_SERVICE] }], optionalServices: [NUS_SERVICE] })
        this.device.addEventListener('gattserverdisconnected', () => this.lost())
      }
      await this.open()
    } catch (error) {
      this.wantConnected = false
      if (error instanceof TransportError) throw error
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        throw new TransportError('cancelled', 'No se eligió ningún huevo Bluetooth.', error)
      }
      throw new TransportError(
        'open',
        'No se pudo conectar por BLE. El firmware SPP clásico no aparece: usa USB o el puente.',
        error,
      )
    }
  }

  async disconnect() {
    this.wantConnected = false
    window.clearTimeout(this.reconnectTimer)
    this.device?.gatt?.disconnect()
    this.setConnected(false)
  }

  async sendLine(line: string) {
    if (!this.connected || !this.rx) throw new TransportError('closed', 'El huevo no está conectado.')
    const data = new TextEncoder().encode(`${line}\n`)
    try {
      await (this.rx.writeValueWithoutResponse ? this.rx.writeValueWithoutResponse(data) : this.rx.writeValue(data))
    } catch (error) {
      this.lost()
      throw new TransportError('write', 'No se pudo escribir por Bluetooth.', error)
    }
  }

  onLine(cb: (line: string) => void) {
    this.lineCbs.add(cb)
    return () => void this.lineCbs.delete(cb)
  }

  onConnectionChange(cb: (connected: boolean) => void) {
    this.connCbs.add(cb)
    return () => void this.connCbs.delete(cb)
  }

  private async open() {
    if (!this.device) return
    const server = await this.device.gatt.connect()
    const service = await server.getPrimaryService(NUS_SERVICE)
    this.rx = await service.getCharacteristic(NUS_RX)
    this.tx = await service.getCharacteristic(NUS_TX)
    await this.tx.startNotifications()
    this.tx.removeEventListener('characteristicvaluechanged', this.onData)
    this.tx.addEventListener('characteristicvaluechanged', this.onData)
    this.attempt = 0
    this.splitter.reset()
    this.setConnected(true)
  }

  private onData = (event: any) => {
    const value = event.target.value as DataView
    const text = new TextDecoder().decode(value)
    for (const line of this.splitter.push(text)) this.lineCbs.forEach((cb) => cb(line))
  }

  private lost() {
    this.lastError = 'Se perdió la conexión Bluetooth.'
    this.setConnected(false)
    if (!this.wantConnected) return
    const delay = RECONNECT_DELAYS[Math.min(this.attempt, RECONNECT_DELAYS.length - 1)]
    this.attempt++
    window.clearTimeout(this.reconnectTimer)
    this.reconnectTimer = window.setTimeout(() => {
      this.open().catch(() => this.lost())
    }, delay)
  }

  private setConnected(connected: boolean) {
    if (connected === this.connected) return
    this.connected = connected
    this.connCbs.forEach((cb) => cb(connected))
  }
}
