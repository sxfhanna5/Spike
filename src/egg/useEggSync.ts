import { useEffect, useRef, type Dispatch } from 'react'
import type { Action, GameState } from '../game/engine'
import { egg, virtualEgg } from '.'
import { EggDirector } from './EggDirector'

/**
 * The single bridge between the game and the egg. EggDirector owns the protocol ordering;
 * this hook only wires React state, buttons and the simulator shortcut.
 */
export function useEggSync(s: GameState, dispatch: Dispatch<Action>) {
  const director = useRef<EggDirector | null>(null)
  if (!director.current) {
    director.current = new EggDirector(egg, (button, source) => {
      if (button === 'help') dispatch({ type: 'HELP', source })
      else dispatch({ type: 'COLOR', index: button === 'circle' ? 0 : button === 'triangle' ? 1 : 2, source })
    })
  }

  useEffect(() => {
    const stop = director.current!.start()
    return stop
  }, [])

  // The link state comes from the device: without this the game never learns that the egg
  // connected and the connect screen stays on "Buscando…" forever.
  useEffect(() => {
    const off = egg.onConnectionChange((connected) => dispatch({ type: 'EGG_CONNECTION', connected }))
    if (egg.connected) dispatch({ type: 'EGG_CONNECTION', connected: true })
    return off
  }, [dispatch])

  // Reviewer jumps and logout set `connected` directly: the simulator follows.
  useEffect(() => {
    if (s.connected && !egg.connected && egg.source === 'virtual') virtualEgg.forceConnected(true)
    if (!s.connected && egg.connected) void egg.disconnect()
  }, [s.connected])

  useEffect(() => {
    director.current!.update(s)
  })
}