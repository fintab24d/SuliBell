import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'

export interface TvMarqueeProps {
  children: ReactNode
  measureKey?: string | number
  speedPxPerSec?: number
  gapPx?: number
  separator?: string
  className?: string
}

/**
 * Híradós stílusú vízszintes szövegpörgető a /display nézethez.
 * Csak akkor indul el, ha a szöveg valóban nem fér ki a rendelkezésre álló helyre.
 */
export const TvMarquee = memo(function TvMarquee({
  children,
  measureKey,
  speedPxPerSec = 68,
  gapPx = 56,
  separator = '✦',
  className,
}: TvMarqueeProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLSpanElement>(null)
  const [metrics, setMetrics] = useState<{ scrolling: boolean; shift: number; dur: number }>({
    scrolling: false,
    shift: 0,
    dur: 8,
  })

  useLayoutEffect(() => {
    const box = boxRef.current
    const primary = primaryRef.current
    if (!box || !primary) return

    let alive = true
    const measure = () => {
      if (!alive || !boxRef.current || !primaryRef.current) return
      const viewportW = boxRef.current.clientWidth
      const contentW = primaryRef.current.getBoundingClientRect().width
      if (viewportW > 0 && contentW > viewportW + 3) {
        const shift = Math.ceil(contentW + gapPx)
        const dur = Math.max(6, Number((shift / Math.max(20, speedPxPerSec)).toFixed(2)))
        setMetrics(prev =>
          prev.scrolling && prev.shift === shift && prev.dur === dur
            ? prev
            : { scrolling: true, shift, dur },
        )
      } else {
        setMetrics(prev => (!prev.scrolling && prev.shift === 0 ? prev : { scrolling: false, shift: 0, dur: 8 }))
      }
    }

    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(box)
    ro?.observe(primary)
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(measure)
    }

    return () => {
      alive = false
      ro?.disconnect()
    }
  }, [measureKey, speedPxPerSec, gapPx])

  const trackStyle = metrics.scrolling
    ? ({
        '--mq-shift': `${metrics.shift}px`,
        '--mq-dur': `${metrics.dur}s`,
      } as CSSProperties)
    : undefined

  return (
    <div
      ref={boxRef}
      className={`tv-mq${metrics.scrolling ? ' is-scrolling' : ''}${className ? ` ${className}` : ''}`}
    >
      <div className="tv-mq-track" style={trackStyle}>
        <span ref={primaryRef} className="tv-mq-item">
          {children}
        </span>
        {metrics.scrolling && (
          <>
            <span className="tv-mq-sep" style={{ width: gapPx, flex: `0 0 ${gapPx}px` }} aria-hidden="true">
              {separator}
            </span>
            <span className="tv-mq-item" aria-hidden="true">
              {children}
            </span>
            <span className="tv-mq-sep" style={{ width: gapPx, flex: `0 0 ${gapPx}px` }} aria-hidden="true">
              {separator}
            </span>
          </>
        )}
      </div>
    </div>
  )
})

export interface TvVerticalMarqueeProps {
  children: ReactNode
  measureKey?: string | number
  speedPxPerSec?: number
  gapPx?: number
  className?: string
}

/**
 * Lassú függőleges hírpörgető a /display többsoros dobozaihoz (pl. hosszú napi menü),
 * amely csak akkor gördül, ha a szöveg függőlegesen nem fér ki.
 */
export const TvVerticalMarquee = memo(function TvVerticalMarquee({
  children,
  measureKey,
  speedPxPerSec = 22,
  gapPx = 28,
  className,
}: TvVerticalMarqueeProps) {
  const boxRef = useRef<HTMLDivElement>(null)
  const primaryRef = useRef<HTMLDivElement>(null)
  const [metrics, setMetrics] = useState<{ scrolling: boolean; shift: number; dur: number }>({
    scrolling: false,
    shift: 0,
    dur: 8,
  })

  useLayoutEffect(() => {
    const box = boxRef.current
    const primary = primaryRef.current
    if (!box || !primary) return

    let alive = true
    const measure = () => {
      if (!alive || !boxRef.current || !primaryRef.current) return
      const viewportH = boxRef.current.clientHeight
      const contentH = primaryRef.current.getBoundingClientRect().height
      if (viewportH > 0 && contentH > viewportH + 3) {
        const shift = Math.ceil(contentH + gapPx)
        const dur = Math.max(7, Number((shift / Math.max(10, speedPxPerSec)).toFixed(2)))
        setMetrics(prev =>
          prev.scrolling && prev.shift === shift && prev.dur === dur
            ? prev
            : { scrolling: true, shift, dur },
        )
      } else {
        setMetrics(prev => (!prev.scrolling && prev.shift === 0 ? prev : { scrolling: false, shift: 0, dur: 8 }))
      }
    }

    measure()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    ro?.observe(box)
    ro?.observe(primary)
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(measure)
    }

    return () => {
      alive = false
      ro?.disconnect()
    }
  }, [measureKey, speedPxPerSec, gapPx])

  const trackStyle = metrics.scrolling
    ? ({
        '--vmq-shift': `${metrics.shift}px`,
        '--vmq-dur': `${metrics.dur}s`,
      } as CSSProperties)
    : undefined

  return (
    <div
      ref={boxRef}
      className={`tv-vmq${metrics.scrolling ? ' is-scrolling' : ''}${className ? ` ${className}` : ''}`}
    >
      <div className="tv-vmq-track" style={trackStyle}>
        <div ref={primaryRef} className="tv-vmq-item">
          {children}
        </div>
        {metrics.scrolling && (
          <>
            <div style={{ height: gapPx }} aria-hidden="true" />
            <div className="tv-vmq-item" aria-hidden="true">
              {children}
            </div>
            <div style={{ height: gapPx }} aria-hidden="true" />
          </>
        )}
      </div>
    </div>
  )
})
