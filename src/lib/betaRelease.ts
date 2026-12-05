import { readSessionToken } from './accountSync'
import { DEFAULT_MAINT, MAINT_PREP_MS, type MaintState } from './maintenance'
import { serverNowMs } from './serverTime'
import { supabase } from './supabase'
import { voterId } from './voter'

export async function saveBetaLiveIds(
  schoolId: string,
  liveIds: string[]
): Promise<{ ok: boolean; error?: string }> {
  if (!schoolId) return { ok: false, error: 'missing_school' }
  const { data, error } = await supabase.rpc('owner_release_action', {
    p_school: schoolId,
    p_player: voterId() || '',
    p_token: readSessionToken() || '',
    p_action: 'set_beta',
    p_payload: { liveIds },
  })
  if (error) return { ok: false, error: error.message }
  if (!data || data.ok !== true) {
    return { ok: false, error: String(data?.error ?? 'unknown_error') }
  }
  return { ok: true }
}

export async function ownerSetLiveMaint(
  schoolId: string,
  currentMaint: MaintState,
  patch: Partial<MaintState> & { forceReload?: boolean; immediate?: boolean }
): Promise<{ ok: boolean; maint?: MaintState; error?: string }> {
  if (!schoolId) return { ok: false, error: 'missing_school' }
  const now = serverNowMs()
  const main = patch.main !== undefined ? patch.main : currentMaint.main
  const tv = patch.tv !== undefined ? patch.tv : currentMaint.tv
  const finished = (currentMaint.main && !main) || (currentMaint.tv && !tv)
  const mainStartsAt = !main
    ? undefined
    : patch.mainStartsAt !== undefined
      ? patch.mainStartsAt
      : !currentMaint.main
        ? (patch.immediate ? now : now + MAINT_PREP_MS)
        : currentMaint.mainStartsAt
  const tvStartsAt = !tv
    ? undefined
    : patch.tvStartsAt !== undefined
      ? patch.tvStartsAt
      : !currentMaint.tv
        ? (patch.immediate ? now : now + MAINT_PREP_MS)
        : currentMaint.tvStartsAt

  const next: MaintState = {
    main,
    tv,
    text: (patch.text !== undefined ? patch.text : currentMaint.text).trim() || DEFAULT_MAINT.text,
    mainStartsAt,
    tvStartsAt,
    reloadAt: finished || patch.forceReload ? now : currentMaint.reloadAt,
  }

  const { data, error } = await supabase.rpc('owner_release_action', {
    p_school: schoolId,
    p_player: voterId() || '',
    p_token: readSessionToken() || '',
    p_action: 'set_live_maint',
    p_payload: next,
  })

  if (error) return { ok: false, error: error.message }
  if (!data || data.ok !== true) {
    return { ok: false, error: String(data?.error ?? 'unknown_error') }
  }

  try {
    const bc = new BroadcastChannel(`sulibell-maint-${schoolId}`)
    bc.postMessage(next)
    bc.close()
  } catch { /* ignore */ }

  try {
    const ch = supabase.channel(`sulibell-maint-${schoolId}`, {
      config: { broadcast: { self: false } },
    })
    ch.subscribe(status => {
      if (status === 'SUBSCRIBED') {
        void ch.send({ type: 'broadcast', event: 'maint', payload: next }).finally(() => {
          setTimeout(() => supabase.removeChannel(ch), 300)
        })
      }
    })
  } catch { /* ignore */ }

  return { ok: true, maint: next }
}
