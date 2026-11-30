import { memo } from 'react'

export const MapArt = memo(function MapArt() {
  return (
    <div className="pointer-events-none absolute top-0 left-0 overflow-hidden select-none" style={{ width: 390, height: 3753, backgroundImage: 'url(/assets/slice-1.png), url(/assets/slice-2.png)', backgroundSize: 'auto, auto', backgroundPosition: '0 0, 0 0', backgroundRepeat: 'no-repeat, no-repeat', backgroundColor: 'transparent' }} aria-hidden>
      <div className="absolute top-0 left-0 origin-top-left" style={{ width: 1044, height: 10046, transform: 'scale(0.37356)', backgroundImage: 'url(/assets/slice-1.png), url(/assets/slice-2.png)', backgroundSize: 'auto, auto', backgroundPosition: '0 0, 0 0', backgroundRepeat: 'no-repeat, no-repeat', backgroundColor: 'transparent' }}>
      </div>
    </div>
  )
})
