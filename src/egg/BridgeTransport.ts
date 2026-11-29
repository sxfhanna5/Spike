import { LineSplitter, TransportError, type EggTransport } from './transport'

const RECONNECT_DELAYS = [1000, 2000, 4000, 8000]

/**
 * WebSocket bridge for classic Bluetooth SPP. A small local program owns the SPP socket and
 * forwards one protocol line per WebSocket message (or newline-delimited text).
 */
export class BridgeTransport implements EggTransport {
  readonly kind = 'bridge' as const
  readonly name = 'Puente Bluetooth SPP'
  connected = false
  lastError = ''

  private socket: WebSocket | null = null
  private wantConnected = false
  private attempt = 0
  private reconnectTimer = 0
  private splitter = new LineSplitter()
  private lineCbs = new Set<(line: string) => void>()
  private connCbs = new Set<(connected: boolean) => void>()

  constructor(readonly url: string) {}

  static supported() {
    return typeof WebSocket !== 'undefined'
  }

  connect() {
    if (!BridgeTransport.supported()) {
      return Promise.reject(new TransportError('unsupported', 'Este navegador no tiene WebSocket.'))
    }
    this.wantConnected = true
    return this.open()
  }

  async disconnect() {
    this.wantConnected = false
    window.clearTimeout(this.reconnectTimer)
    this.socket?.close()
    this.socket = null
    this.setConnected(false)
  }

  sendLine(line: string) {
    if (!this.connected || this.socket?.readyState !== WebSocket.OPEN) {
      throw new TransportError('closed', 'El puente no está conectado.')
    }
    this.socket.send(`${line}\n`)
  }

  onLine(cb: (line: string) => void) {
    this.lineCbs.add(cb)
    return () => void this.lineCbs.delete(cb)
  }

  onConnectionChange(cb: (connected: boolean) => void) {
    this.connCbs.add(cb)
    return () => void this.connCbs.delete(cb)
  }

  private open() {
    return new Promise<void>((resolve, reject) => {
      let settled = false
      const socket = new WebSocket(this.url)
      this.socket = socket
      this.splitter.reset()

      const timer = window.setTimeout(() => {
        if (settled) return
        settled = true
        reject(new TransportError('bridge', `El puente no respondió en ${this.url}.`))
        socket.close()
      }, 5000)

      socket.onopen = () => {
        window.clearTimeout(timer)
        if (settled) return
        settled = true
        this.attempt = 0
        this.setConnected(true)
        resolve()
      }
      socket.onmessage = (event) => {
        const text = typeof event.data === 'string' ? event.data : ''
        for (const line of this.splitter.push(text)) this.lineCbs.forEach((cb) => cb(line))
      }
      socket.onerror = () => {
        window.clearTimeout(timer)
        if (!settled) {
          settled = true
          reject(new TransportError('bridge', `No se pudo abrir el puente en ${this.url}.`))
        }
      }
      socket.onclose = () => {
        window.clearTimeout(timer)
        if (this.socket === socket) this.socket = null
        this.setConnected(false)
        if (!settled) {
          settled = true
          reject(new TransportError('bridge', `El puente cerró la conexión en ${this.url}.`))
          return
        }
        if (!this.wantConnected) return
        this.lastError = 'Se perdió la conexión con el puente Bluetooth.'
        const delay = RECONNECT_DELAYS[Math.min(this.attempt, RECONNECT_DELAYS.length - 1)]
        this.attempt++
        window.clearTimeout(this.reconnectTimer)
        this.reconnectTimer = window.setTimeout(() => {
          this.open().catch(() => {})
        }, delay)
      }
    })
  }

  private setConnected(connected: boolean) {
    if (connected === this.connected) return
    this.connected = connected
    this.connCbs.forEach((cb) => cb(connected))
  }
}
