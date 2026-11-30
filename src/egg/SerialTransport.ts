import { LineSplitter, TransportError, type EggTransport } from './transport'

const BAUD_RATE = 115200

/** Web Serial transport. Works with the ESP32 over USB (no Bluetooth pairing needed). */
export class SerialTransport implements EggTransport {
  readonly kind = 'serial' as const
  readonly name = 'USB Serial 115200'
  connected = false
  lastError = ''

  private port: SerialPort | null = null
  private reader: ReadableStreamDefaultReader<string> | null = null
  private writer: WritableStreamDefaultWriter<string> | null = null
  private splitter = new LineSplitter()
  private lineCbs = new Set<(line: string) => void>()
  private connCbs = new Set<(connected: boolean) => void>()
  private closing = false

  static supported() {
    return typeof navigator !== 'undefined' && 'serial' in navigator
  }

  async connect() {
    if (this.connected) return
    if (!SerialTransport.supported()) {
      throw new TransportError(
        'unsupported',
        'Este navegador no tiene Web Serial. Usa Chrome/Edge en computadora o el puente Bluetooth.',
      )
    }

    try {
      if (!this.port) this.port = await navigator.serial!.requestPort()
      await this.port.open({ baudRate: BAUD_RATE })
      this.port.addEventListener('disconnect', this.onPortDisconnect)
      this.startRead()
      this.setConnected(true)
    } catch (error) {
      await this.closePort()
      if (error instanceof TransportError) throw error
      if (error instanceof DOMException && error.name === 'NotFoundError') {
        throw new TransportError('cancelled', 'No se eligió ningún dispositivo USB.', error)
      }
      throw new TransportError('open', 'No se pudo abrir el puerto USB. Cierra el monitor serie y reintenta.', error)
    }
  }

  async disconnect() {
    this.closing = true
    await this.closePort()
    this.closing = false
    this.setConnected(false)
  }

  async sendLine(line: string) {
    if (!this.connected || !this.writer) throw new TransportError('closed', 'El huevo no está conectado.')
    try {
      await this.writer.write(`${line}\n`)
    } catch (error) {
      this.lost('No se pudo escribir en el puerto USB.')
      throw new TransportError('write', 'No se pudo escribir en el puerto USB.', error)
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

  private startRead() {
    if (!this.port?.readable || !this.port.writable) throw new TransportError('open', 'El puerto USB no tiene flujo de datos.')
    this.splitter.reset()
    const encoder = new TextEncoderStream()
    void encoder.readable.pipeTo(this.port.writable).catch(() => {})
    this.writer = encoder.writable.getWriter()
    const reader = (this.port.readable as ReadableStream<Uint8Array>).pipeThrough(new TextDecoderStream() as unknown as TransformStream<Uint8Array, string>).getReader()
    this.reader = reader
    void this.readLoop(reader)
  }

  private async readLoop(reader: ReadableStreamDefaultReader<string>) {
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        for (const line of this.splitter.push(value)) this.lineCbs.forEach((cb) => cb(line))
      }
      if (!this.closing && this.connected) this.lost('El huevo dejó de enviar datos por USB.')
    } catch {
      if (!this.closing && this.connected) this.lost('Se perdió la conexión USB con el huevo.')
    }
  }

  private onPortDisconnect = () => {
    if (!this.closing) this.lost('Se desconectó el cable USB.')
  }

  private lost(message: string) {
    this.lastError = message
    void this.closePort()
    this.setConnected(false)
  }

  private async closePort() {
    const port = this.port
    this.port = null
    try {
      port?.removeEventListener('disconnect', this.onPortDisconnect)
    } catch {
      /* port already gone */
    }
    try {
      await this.reader?.cancel()
    } catch {
      /* already cancelled */
    }
    this.reader = null
    try {
      await this.writer?.close()
    } catch {
      /* already closed */
    }
    this.writer = null
    try {
      await port?.close()
    } catch {
      /* already closed */
    }
  }

  private setConnected(connected: boolean) {
    if (connected === this.connected) return
    this.connected = connected
    this.connCbs.forEach((cb) => cb(connected))
  }
}
