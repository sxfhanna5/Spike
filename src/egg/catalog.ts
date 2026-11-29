import effects from './effects.json'
import type { EffectName } from './types'

export interface EffectInfo {
  name: EffectName
  desc: string
  dur: number
  loop: boolean
}

const definitions = effects.effects as Record<string, { desc?: string; dur?: number; loop?: boolean }>

/** Single catalog shared by the simulator, the firmware generator and this app. */
export const EFFECT_CATALOG: EffectInfo[] = (Object.keys(definitions) as EffectName[]).map((name) => ({
  name,
  desc: definitions[name].desc ?? '',
  dur: definitions[name].dur ?? 0,
  loop: definitions[name].loop ?? false,
}))

export const EFFECT_NAMES = EFFECT_CATALOG.map((effect) => effect.name)
