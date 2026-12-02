import { useEffect, useRef } from 'react'
import type { GameState } from '../game/engine'
import { sfx } from './sfx'

/**
 * Watches real game state transitions and triggers contextual SFX once per event.
 * Never fires on initial hydration or accidental React re-renders.
 */
export function useSfxSync(s: GameState) {
  const prevRef = useRef<GameState | null>(null)

  useEffect(() => {
    const prev = prevRef.current
    prevRef.current = s
    if (!prev) return

    // 1. Egg BLE connection established
    if (!prev.connected && s.connected) {
      sfx.play('unlock')
      return
    }

    // 2. Modals / overlays open & close
    if (prev.overlay !== s.overlay) {
      if (s.overlay && !prev.overlay) {
        sfx.play('modalOpen')
      } else if (!s.overlay && prev.overlay && prev.screen === s.screen) {
        sfx.play('modalClose')
      }
    }

    // 2b. Physical egg option selection feedback (guess & master mode)
    if (
      (prev.selected === null && s.selected !== null) ||
      (prev.teacherSelected === null && s.teacherSelected !== null)
    ) {
      sfx.play('select')
      return
    }

    // 3. Screen-level activity & achievement transitions
    if (prev.screen !== s.screen) {
      if (s.screen === 'good') {
        if (s.teacherPhase === 'learned') {
          // Unlocked a Master Seal after teaching together
          sfx.play('unlock')
        } else if (s.level === 5) {
          // Completed a full spelled-out word in Module 5
          sfx.play('wordComplete')
        } else {
          sfx.play('correct')
        }
        return
      }

      if (s.screen === 'almost') {
        sfx.play('wrong')
        return
      }

      if (s.screen === 'hatch') {
        sfx.play('unlock')
        return
      }

      // Brief discreet transition moving to the next exercise/phase
      if (
        (prev.screen === 'sign' && s.screen === 'guess') ||
        (prev.screen === 'good' && (s.screen === 'sign' || s.screen === 'write'))
      ) {
        sfx.play('next')
      }
    }

    // 4. In-screen phase transitions (write: sign -> write, master: show -> retry)
    if (
      (prev.screen === 'write' && s.screen === 'write' && prev.write.stage !== s.write.stage) ||
      (prev.screen === 'master' && s.screen === 'master' && prev.teacherPhase !== s.teacherPhase)
    ) {
      sfx.play('next')
      return
    }

    // 5. Level-up / final celebration on the map
    if (prev.fx.key !== s.fx.key && s.screen === 'map' && (s.fx.mode === 'levelup' || s.fx.mode === 'final')) {
      sfx.play('levelComplete')
    }
  }, [s])
}
