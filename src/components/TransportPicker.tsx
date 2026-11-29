import { transportOptions } from '../egg'
import type { TransportKind } from '../egg/types'
import { Icon } from './glyphs'

const ICONS: Record<TransportKind, 'download' | 'bluetooth' | 'sparkle' | 'play'> = {
  serial: 'download',
  ble: 'bluetooth',
  bridge: 'sparkle',
  virtual: 'play',
}

export function TransportPicker({
  value,
  onChange,
  allowVirtual = false,
  disabled = false,
}: {
  value: TransportKind
  onChange: (kind: TransportKind) => void
  allowVirtual?: boolean
  disabled?: boolean
}) {
  const options = transportOptions().filter((option) => allowVirtual || option.kind !== 'virtual')
  const selected = options.find((option) => option.kind === value)

  return (
    <div className="w-full">
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cómo conectar el huevo">
        {options.map((option) => {
          const active = option.kind === value
          return (
            <button
              key={option.kind}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled || !option.supported}
              onClick={() => onChange(option.kind)}
              title={option.reason ?? option.detail}
              className={`flex min-h-[58px] items-center gap-2 rounded-[18px] border-2 px-3 text-left transition ${
                active ? 'border-[#45C1FF] bg-[#EAF8FF]' : 'border-black/10 bg-white'
              } ${option.supported ? '' : 'opacity-45'} disabled:cursor-not-allowed`}
            >
              <span className={`grid size-8 shrink-0 place-items-center rounded-full ${active ? 'bg-[#45C1FF] text-white' : 'bg-ink/5 text-ink2'}`}>
                <Icon name={ICONS[option.kind]} size={18} color={active ? '#FFFFFF' : '#4A5A8C'} />
              </span>
              <span className="min-w-0">
                <span className="block font-display text-[14px] leading-4 font-semibold">{option.label}</span>
                <span className="mt-0.5 block font-sans text-[11px] leading-3 font-bold text-ink2">{option.supported ? option.detail : option.reason}</span>
              </span>
            </button>
          )
        })}
      </div>
      {selected && !selected.supported && (
        <p className="mt-2 rounded-xl bg-[#FFF3E8] px-3 py-2 font-sans text-[13px] leading-4 font-bold text-[#B15A00]">{selected.reason}</p>
      )}
      <p className="mt-2 font-sans text-[12px] leading-4 font-semibold text-ink2">
        El firmware SPP clásico no aparece en Bluetooth del navegador: usa USB o el puente local.
      </p>
    </div>
  )
}
