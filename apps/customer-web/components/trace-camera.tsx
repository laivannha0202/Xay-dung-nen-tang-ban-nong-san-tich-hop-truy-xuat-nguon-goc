'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import QrScanner from 'qr-scanner'
import { Icon } from '@agrimarket/ui'

export function TraceCamera() {
  const router = useRouter()
  const video = useRef<HTMLVideoElement>(null)
  const [active, setActive] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const element = video.current
    if (!active || !element) return
    let scanner: QrScanner | undefined
    let closed = false
    async function start(target: HTMLVideoElement) {
      try {
        scanner = new QrScanner(target, ({ data }) => {
          if (closed || !data.trim()) return
          closed = true
          setActive(false)
          router.push(`/t?q=${encodeURIComponent(data)}`)
        }, { preferredCamera: 'environment', returnDetailedScanResult: true })
        await scanner.start()
      } catch {
        if (closed) return
        setActive(false)
        setError('Không mở được camera. Kiểm tra quyền truy cập camera hoặc nhập mã tem bên dưới.')
      }
    }
    void start(element)
    return () => {
      closed = true
      scanner?.destroy()
    }
  }, [active, router])

  return (
    <div className="space-y-2">
      {active && <video ref={video} muted playsInline aria-label="Căn mã QR vào giữa khung" className="aspect-video w-full rounded-xl bg-ink-900 object-cover" />}
      <button className="btn-secondary w-full" type="button" onClick={() => { setError(''); setActive(!active) }}>
        <Icon name={active ? 'close' : 'qr'} className="size-4" />
        {active ? 'Tắt camera' : 'Quét mã QR bằng camera'}
      </button>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
    </div>
  )
}
