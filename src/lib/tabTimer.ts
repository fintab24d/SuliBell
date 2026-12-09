/**
 * Háttérfülön is pontosan 1 másodpercenként ütemező Web Worker időzítő,
 * hogy a `document.title` élő visszaszámláló akkor is frissüljön, amikor a felhasználó másik fülön van.
 */

const WORKER_CODE =
  'let t=null;onmessage=e=>{if(e.data==="start"){if(!t)t=setInterval(()=>postMessage(0),1000)}else if(e.data==="stop"){if(t){clearInterval(t);t=null}}};'

const listeners = new Set<() => void>()
let worker: Worker | null = null
let workerFailed = false
let fallbackTimer: number | null = null

function notifyAll() {
  for (const cb of listeners) cb()
}

function ensureRunning() {
  if (typeof window === 'undefined') return
  if (!worker && !workerFailed && typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
    try {
      const blob = new Blob([WORKER_CODE], { type: 'application/javascript' })
      const url = URL.createObjectURL(blob)
      const w = new Worker(url)
      URL.revokeObjectURL(url)
      w.onmessage = () => notifyAll()
      w.onerror = () => {
        workerFailed = true
        try { w.terminate() } catch { /* ignore */ }
        worker = null
        if (listeners.size > 0 && fallbackTimer === null) {
          fallbackTimer = window.setInterval(notifyAll, 1000)
        }
      }
      worker = w
    } catch {
      workerFailed = true
    }
  }
  if (worker) {
    worker.postMessage('start')
  } else if (fallbackTimer === null) {
    fallbackTimer = window.setInterval(notifyAll, 1000)
  }
}

function stopIfIdle() {
  if (listeners.size > 0) return
  if (worker) {
    try { worker.postMessage('stop') } catch { /* ignore */ }
  }
  if (fallbackTimer !== null) {
    window.clearInterval(fallbackTimer)
    fallbackTimer = null
  }
}

export function subscribeBackgroundSecondTick(cb: () => void): () => void {
  listeners.add(cb)
  if (listeners.size === 1) ensureRunning()
  return () => {
    listeners.delete(cb)
    stopIfIdle()
  }
}
