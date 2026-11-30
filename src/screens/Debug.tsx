import { useEffect, useRef, useState } from 'react'
import { useGame } from '../game/context'
import { Btn, Screen } from '../components/ui'
import { Icon } from '../components/glyphs'
import { TransportPicker } from '../components/TransportPicker'
import { eggManager, type EggLogEntry } from '../egg'
import { errorMessage } from '../egg/transport'
import type { TransportKind } from '../egg/types'
import { SkyHills } from '../art/SkyHills'

const QUICK = ['PING', 'HELLO?', 'VER', 'ST', 'MODE:GAME', 'MODE:TEST', 'INP:0', 'INP:1', 'P:0', 'P:1', 'H:6', 'C:FF8001', 'FX:OK', 'FX:RAINBOW', 'FX:IDLE', 'RST']

function time(at: number) {
  return new Date(at).toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

export function EggDebug() {
  const { dispatch } = useGame()
  const [kind, setKind] = useState<TransportKind>(eggManager.activeKind)
  const [connected, setConnected] = useState(eggManager.connected)
  const [error, setError] = useState(eggManager.lastError)
  const [logs, setLogs] = useState<EggLogEntry[]>(eggManager.getLog())
  const [line, setLine] = useState('')
  const [bridgeUrl, setBridgeUrl] = useState(eggManager.bridgeUrlValue)
  const [busy, setBusy] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const sync = () => {
      setLogs(eggManager.getLog())
      setConnected(eggManager.connected)
      setError(eggManager.lastError)
    }
    const offLog = eggManager.onLog(sync)
    const offConn = eggManager.onConnectionChange(sync)
    const timer = window.setInterval(sync, 1000)
    return () => {
      offLog()
      offConn()
      window.clearInterval(timer)
    }
  }, [])

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [logs])

  const choose = (next: TransportKind) => {
    eggManager.setKind(next)
    setKind(next)
    setConnected(false)
    setError('')
  }

  const connect = async () => {
    setBusy(true)
    setError('')
    try {
      await eggManager.connect()
    } catch (reason) {
      setError(errorMessage(reason))
    } finally {
      setBusy(false)
      setConnected(eggManager.connected)
    }
  }

  const send = (text = line) => {
    const value = text.trim()
    if (!value) return
    eggManager.sendCommand(value)
    if (text === line) setLine('')
  }

  return (
    <Screen bg="#DDF4FF">
      <SkyHills />
      <div className="relative z-10 flex h-full flex-col overflow-hidden px-5" style={{ paddingTop: 'calc(1rem + env(safe-area-inset-top, 0px))', paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))' }}>
        <header className="flex items-center gap-3">
          <button type="button" onClick={() => dispatch({ type: 'GOTO', screen: 'profile' })} className="btn3d grid size-12 shrink-0 place-items-center rounded-full" style={{ '--bg': '#fff', '--edge': '#D9DEE7', '--fg': '#4A5A8C', padding: 0, minHeight: 48 } as React.CSSProperties}>
            <Icon name="arrowLeft" size={22} solid color="#4A5A8C" />
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-[26px] leading-7 font-semibold">Huevo · depuración</h1>
            <p className="truncate font-sans text-[13px] font-bold text-ink2">{eggManager.transportName} · {connected ? 'conectado' : 'sin conexión'}</p>
          </div>
          <span className={`ml-auto size-3 shrink-0 rounded-full ${connected ? 'bg-[#369C00]' : 'bg-[#9AA5B1]'}`} />
        </header>

        <div className="mt-4 flex-1 overflow-y-auto pb-3 no-scrollbar">
          <section className="card p-4">
            <TransportPicker value={kind} onChange={choose} allowVirtual disabled={busy} />
            {kind === 'bridge' && (
              <div className="mt-3 flex gap-2">
                <input value={bridgeUrl} onChange={(event) => setBridgeUrl(event.target.value)} className="min-w-0 flex-1 rounded-xl border-2 border-black/10 bg-white px-3 py-2 font-mono text-[13px] font-bold" aria-label="URL del puente" />
                <Btn full={false} variant="secondary" onClick={() => eggManager.setBridgeUrl(bridgeUrl)}>Guardar</Btn>
              </div>
            )}
            <div className="mt-4 flex gap-2">
              <Btn onClick={connect} disabled={busy || connected} icon="play">{connected ? 'Conectado' : busy ? 'Conectando…' : 'Conectar'}</Btn>
              <Btn full={false} variant="secondary" onClick={() => void eggManager.disconnect()} disabled={!connected}>Desconectar</Btn>
            </div>
            {error && <p className="mt-3 rounded-xl bg-[#FFF0EC] px-3 py-2 font-sans text-[13px] leading-4 font-bold text-[#B3341F]">{error}</p>}
          </section>

          <section className="card mt-3 p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-[18px] font-semibold">Enviar comando</h2>
              <button type="button" onClick={() => { eggManager.clearLog(); setLogs(eggManager.getLog()) }} className="font-sans text-[13px] font-bold text-ink2 underline">Limpiar registro</button>
            </div>
            <div className="mt-3 flex gap-2">
              <input value={line} onChange={(event) => setLine(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') send() }} placeholder="H:6" className="min-w-0 flex-1 rounded-xl border-2 border-black/10 bg-white px-3 py-2 font-mono text-[14px] font-bold" aria-label="Comando para el huevo" />
              <Btn full={false} onClick={() => send()} disabled={!connected}>Enviar</Btn>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {QUICK.map((cmd) => (
                <button key={cmd} type="button" disabled={!connected} onClick={() => send(cmd)} className="rounded-full bg-white px-2.5 py-1 font-mono text-[12px] font-bold text-ink2 shadow-sm disabled:opacity-40">{cmd}</button>
              ))}
            </div>
          </section>

          <section className="card mt-3 p-4">
            <h2 className="font-display text-[18px] font-semibold">Registro</h2>
            <div ref={logRef} className="mt-2 h-[280px] overflow-y-auto rounded-xl bg-[#1E2640] p-3 font-mono text-[12px] leading-5 text-[#D9F4FF]">
              {logs.length === 0 && <p className="text-white/50">Sin mensajes todavía.</p>}
              {logs.map((entry, index) => (
                <div key={`${entry.at}-${index}`} className="flex gap-2">
                  <span className="shrink-0 text-white/40">{time(entry.at)}</span>
                  <span className={`shrink-0 font-bold ${entry.dir === 'out' ? 'text-[#FFD166]' : entry.dir === 'in' ? 'text-[#8CE99A]' : 'text-[#74C0FC]'}`}>{entry.dir === 'out' ? '→' : entry.dir === 'in' ? '←' : '·'}</span>
                  <span className="break-all">{entry.line}</span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </Screen>
  )
}
