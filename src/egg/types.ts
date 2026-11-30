/** The 4 buttons of the egg: yellow, blue, purple and the white "no entendí". */
export type EggButton = 'circle' | 'triangle' | 'square' | 'help'
export type EffectName = 'WAIT' | 'CONNECT' | 'PRESS' | 'TURN_N' | 'TURN_P' | 'OK' | 'CASI' | 'TEACH' | 'LEARNED' | 'LEVELUP' | 'HATCH' | 'FINAL' | 'RAINBOW'
/** What the ring shows when no effect is running: map = progress bar, kid/parent = turn colour, master = light purple. */
export type EggScene = 'MAP' | 'KID' | 'PARENT' | 'MASTER' | 'OFF'

export type EggSource = 'physical' | 'virtual'
export type TransportKind = 'serial' | 'ble' | 'bridge' | 'virtual'

/**
 * The only thing the rest of the app knows about the egg. Implementations:
 * VirtualEgg (simulator), HardwareEgg over Web Serial, BLE NUS or a bridge.
 */
export interface EggDevice {
  readonly connected: boolean
  /** Where button presses come from. */
  readonly source?: EggSource
  /** Human-readable transport name for the connection/debug UI. */
  readonly transportName?: string
  /** Opens the link. Rejects if it fails. */
  connect(): Promise<void>
  /** Closes the link on purpose: no automatic reconnection afterwards. */
  disconnect(): Promise<void>
  /** Heat LEDs, 0..12. */
  setHeat(leds: number): void
  /** Base colour of the module, "#RRGGBB". */
  setColor(hex: string): void
  /** Plays a light effect on top of the heat; the ring then returns to the heat. */
  play(effect: EffectName): void
  onButton(cb: (button: EggButton) => void): () => void
  onConnectionChange(cb: (connected: boolean) => void): () => void

  /* ---- optional capabilities used by EggDirector / the debug screen ---- */
  setInput?(enabled: boolean): void
  setScene?(scene: EggScene): void
  stopEffect?(): void
  sendCommand?(line: string): void
  onEffectEnd?(cb: (effect: string) => void): () => void
  onLine?(cb: (line: string) => void): () => void
  onSend?(cb: (line: string) => void): () => void
}

export const BUTTON_CODE: Record<EggButton, string> = { circle: '1', triangle: '2', square: '3', help: 'Q' }
export const CODE_BUTTON: Record<string, EggButton> = { '1': 'circle', '2': 'triangle', '3': 'square', Q: 'help' }
