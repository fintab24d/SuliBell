import { useEffect, useRef } from 'react'
import { isFestiveVibeSeason } from './lib/vibeSeason'

function shouldUseChristmasCursor(): boolean {
  const ht = document.documentElement.dataset.holidayTheme
  if (ht === 'christmas' || ht === 'aurora' || ht === 'gingerbread') return true
  try {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' })
    return isFestiveVibeSeason(today)
  } catch {
    return false
  }
}

/** Egyedi Windows-stílusú neon / karácsonyi egérkurzor: hardveres OS kurzorkép (nulla késleltetés) + kattintási szikrahullám.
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
    const syncXmas = () => {
      html.classList.toggle('cursor-xmas', shouldUseChristmasCursor())
    }
    syncXmas()

    const obs = new MutationObserver(syncXmas)
    obs.observe(html, { attributes: true, attributeFilter: ['data-holiday-theme'] })

    const up = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || html.dataset.potato === '1') return
      const isXmas = html.classList.contains('cursor-xmas')
      const p = document.createElement('div') // szikra-kör (ünnepi módban hópehely-csillaggal) a kattintás helyén
      p.className = isXmas ? 'cur-pop xmas' : 'cur-pop'
      p.style.left = `${e.clientX}px`
      p.style.top = `${e.clientY}px`
      p.innerHTML = isXmas ? '<i></i><b>❄</b>' : '<i></i>'
      const cleanup = () => p.remove()
      p.addEventListener('animationend', cleanup, { once: true })
      window.setTimeout(cleanup, 650)
      el.appendChild(p)
    }

    window.addEventListener('pointerup', up, { passive: true })
    return () => {
      obs.disconnect()
      html.classList.remove('cursor-on', 'cursor-xmas')
      window.removeEventListener('pointerup', up)
    }
  }, [])

  return <div ref={root} className="cur" aria-hidden="true" />
}
