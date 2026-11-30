import type { TransportKind } from './types'

export type TransportErrorCode = 'unsupported' | 'cancelled' | 'open' | 'closed' | 'write' | 'bridge'

export class TransportError extends Error {
  constructor(
    readonly code: TransportErrorCode,
    message: string,
    readonly cause?: unknown,
  ) {
    super(message)
    this.name = 'TransportError'
  }
}

/** Byte/line transport shared by USB Serial, BLE NUS and a WebSocket bridge. */
export interface EggTransport {
  readonly kind: Exclude<TransportKind, 'virtual'>
  readonly name: string
  readonly connected: boolean
  connect(): Promise<void>
  disconnect(): Promise<void>
  sendLine(line: string): void | Promise<void>
  onLine(cb: (line: string) => void): () => void
  onConnectionChange(cb: (connected: boolean) => void): () => void
}

export function errorMessage(error: unknown): string {
  if (error instanceof TransportError) return error.message
  if (error instanceof Error) {
    if (error.name === 'NotFoundError') return 'No se eligió ningún dispositivo.'
    if (error.name === 'SecurityError') return 'El navegador bloqueó el acceso al dispositivo.'
    return error.message
  }
  return 'No se pudo conectar con el huevo.'
}

/** Splits a stream chunk into complete lines, keeping the trailing partial line. */
export class LineSplitter {
  private buffer = ''

  push(chunk: string): string[] {
    this.buffer += chunk.replace(/\r/g, '')
    const lines = this.buffer.split('\n')
    this.buffer = lines.pop() ?? ''
    return lines.map((line) => line.trim()).filter(Boolean)
  }

  reset() {
    this.buffer = ''
  }
}
