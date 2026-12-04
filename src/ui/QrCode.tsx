import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

export function QrCode({ value, size = 160 }: { value: string; size?: number }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let live = true
    QRCode.toDataURL(value, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' }).then((u) => live && setSrc(u))
    return () => {
      live = false
    }
  }, [value, size])
  return src ? <img src={src} width={size} height={size} alt={`QR code ${value}`} className="rounded bg-white p-1" /> : <div style={{ width: size, height: size }} />
}
