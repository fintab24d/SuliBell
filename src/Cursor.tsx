import { useEffect, useRef } from 'react'

/** Egyedi egérkurzor: hardveres OS kurzorkép (nulla késleltetés) + finom kattintási hullám.
 *  Csak egérrel, finom mutatóval (hover: hover) és mozgáscsökkentés nélkül él; a TV-módban (/display) és az /admin-on nincs.
 *  A billentyűzetes fókuszkeret érintetlen marad. Beágyazás: a main.tsx-ben, minden oldalon. */
export default function Cursor() {
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (location.pathname.startsWith('/display') || location.pathname.startsWith('/admin')) return
    if (!matchMedia('(hover: hover) and (pointer: fine)').matches || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const el = root.current
    if (!el) return

    const html = document.documentElement
    html.classList.add('cursor-on')

    const up = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || html.dataset.potato === '1') return
      const p = document.createElement('div')
      p.className = 'cur-pop'
      p.style.left = `${e.clientX}px`
      p.style.top = `${e.clientY}px`
      p.innerHTML = '<i></i>'
      const cleanup = () => p.remove()
      p.addEventListener('animationend', cleanup, { once: true })
      window.setTimeout(cleanup, 650)
      el.appendChild(p)
    }

    window.addEventListener('pointerup', up, { passive: true })
    return () => {
      html.classList.remove('cursor-on')
      window.removeEventListener('pointerup', up)
    }
  }, [])

  return <div ref={root} className="cur" aria-hidden="true" />
}
