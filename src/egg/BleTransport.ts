import { LineSplitter, TransportError, type EggTransport } from './transport'
import { eggManager } from './manager'

const NUS_SERVICE = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'
const RECONNECT_DELAYS = [1000, 2000, 4000, 8000, 10000]

function withTimeout<T>(promise: Promise<T>, ms: number, errorMessage: string): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      window.setTimeout(() => reject(new TransportError('open', errorMessage)), ms)
    ),
  ])
}

export class BleTransport implements EggTransport {
  readonly kind = 'ble' as const
  readonly name = 'Bluetooth BLE (NUS)'
  connected = false
  lastError = ''

  private device: any = null
  private rx: any = null
  private tx: any = null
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
        ;(eggManager as any).log?.('sys', 'BLE: dispositivo elegido')
      }
      await this.open()
    } catch (error) {
      this.wantConnected = false
      this.disconnectClean()
      if (error instanceof TransportError) throw error
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        throw new TransportError('cancelled', 'No se eligió ningún huevo Bluetooth.', error)
      }
      throw error
    }
  }

  async disconnect() {
    this.wantConnected = false
    window.clearTimeout(this.reconnectTimer)
    await this.disconnectClean()
    this.setConnected(false)
  }

  private async disconnectClean() {
    try {
      if (this.device?.gatt?.connected) {
        this.device.gatt.disconnect()
      }
    } catch {
      /* ignore */
    }
  }

  async sendLine(line: string) {
    if (!this.connected || !this.rx) throw new TransportError('closed', 'El huevo no está conectado.')
    const data = new TextEncoder().encode(line + '\n')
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

    if (this.device.gatt?.connected) {
      this.device.gatt.disconnect()
      await new Promise((r) => window.setTimeout(r, 400))
    }

    let server: any = null
    let lastErr: any = null
    for (let i = 1; i <= 3; i++) {
      try {
        server = await withTimeout(
          this.device.gatt.connect(),
          12000,
          'El huevo no respondió al conectar el GATT (intento ' + i + '/3). Reinicia la caja e intenta otra vez.'
        )
        break
      } catch (err) {
        lastErr = err
        if (i < 3) {
          await new Promise((r) => window.setTimeout(r, 800))
        }
      }
    }
    if (!server) {
      this.disconnectClean()
      throw lastErr instanceof TransportError
        ? lastErr
        : new TransportError('open', 'No se pudo conectar el GATT. Reinicia la caja e intenta otra vez.', lastErr)
    }

    ;(eggManager as any).log?.('sys', 'GATT conectado')
    await new Promise((r) => window.setTimeout(r, 600))

    let service: any = null
    let serviceErr: any = null
    for (let i = 1; i <= 3; i++) {
      try {
        service = await withTimeout(
          server.getPrimaryService(NUS_SERVICE),
          10000,
          'No se encontró el servicio NUS (intento ' + i + '/3). Reinicia la caja e intenta otra vez.'
        )
        break
      } catch (err) {
        serviceErr = err
        if (i < 3) {
          await new Promise((r) => window.setTimeout(r, 700))
        }
      }
    }
    if (!service) {
      this.disconnectClean()
      throw serviceErr instanceof TransportError
        ? serviceErr
        : new TransportError('open', 'No se encontró el servicio NUS. Reinicia la caja e intenta otra vez.', serviceErr)
    }

    ;(eggManager as any).log?.('sys', 'servicio NUS encontrado')

    this.rx = await withTimeout(
      service.getCharacteristic(NUS_RX),
      10000,
      'No se encontró la característica RX. Reinicia la caja e intenta otra vez.'
    )
    this.tx = await withTimeout(
      service.getCharacteristic(NUS_TX),
      10000,
      'No se encontró la característica TX. Reinicia la caja e intenta otra vez.'
    )

    ;(eggManager as any).log?.('sys', 'características listas')

    this.tx.removeEventListener('characteristicvaluechanged', this.onData)
    this.tx.addEventListener('characteristicvaluechanged', this.onData)

    let notifSuccess = false
    let notifErr: any = null
    for (let i = 1; i <= 2; i++) {
      try {
        await withTimeout(
          this.tx.startNotifications(),
          8000,
          'No se pudieron activar las notificaciones (intento ' + i + '/2). Reinicia la caja e intenta otra vez.'
        )
        notifSuccess = true
        break
      } catch (err) {
        notifErr = err
        if (i < 2) {
          await new Promise((r) => window.setTimeout(r, 700))
        }
      }
    }
    if (!notifSuccess) {
      this.disconnectClean()
      throw notifErr instanceof TransportError
        ? notifErr
        : new TransportError('open', 'No se pudieron activar las notificaciones. Reinicia la caja e intenta otra vez.', notifErr)
    }

    ;(eggManager as any).log?.('sys', 'notificaciones activas')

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
      this.open().catch(() => {
        this.disconnectClean()
        this.lost()
      })
    }, delay)
  }

  private setConnected(connected: boolean) {
    if (connected === this.connected) return
    this.connected = connected
    this.connCbs.forEach((cb) => cb(connected))
  }
}
