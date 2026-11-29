import { BleTransport } from './BleTransport'
import { HardwareEgg } from './HardwareEgg'

/** Backwards-compatible name: the BLE egg now uses the same protocol adapter as USB. */
export class BleEgg extends HardwareEgg {
  constructor() {
    super(new BleTransport())
  }
}
