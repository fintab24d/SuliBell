// SuliBell 2FA Email Küldő & Hitelesítő (Supabase Edge Function)
// Titkok (Supabase → Edge Functions → Secrets): RESEND_API_KEY (opcionálisan RESEND_FROM = 'SuliBell 2FA <noreply@sulibell.com>')
// Tartalék: SMTP_USER + SMTP_PASS (Gmail App Password)
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

function randomSixDigitCode(): string {
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return String(buf[0] % 1_000_000).padStart(6, '0')
}

function toBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i])
  }
  return btoa(bin)
}

function extractJwtSessionId(authHeader: string | null): string | null {
  if (!authHeader) return null
  const token = authHeader.replace(/^Bearer\s+/i, '').trim()
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const pad = b64 + '='.repeat((4 - (b64.length % 4)) % 4)
    const json = JSON.parse(atob(pad))
    const sid = typeof json?.session_id === 'string' ? json.session_id.trim() : ''
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sid) ? sid : null
  } catch {
    return null
  }
}

async function sendTwoFaEmail(toEmail: string, code: string, kind: string, playerName?: string): Promise<void> {
  const resendKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim()
  const resendFrom = (Deno.env.get('RESEND_FROM') ?? '').trim() || 'SuliBell 2FA <noreply@sulibell.com>'
  const smtpUser = (Deno.env.get('SMTP_USER') ?? '').trim()
  const smtpPass = (Deno.env.get('SMTP_PASS') ?? '').replace(/\s+/g, '').trim()

  const isAdmin = kind === 'admin_login' || kind === 'admin_session'
  const subject = isAdmin
    ? `SuliBell Admin 2FA kód: ${code}`
    : `SuliBell Belépési 2FA kód: ${code}`
  const label = isAdmin
    ? 'Adminisztrátori belépés (/admin)'
    : `Játékosprofil belépés${playerName ? ` (${playerName})` : ''}`

  const html = `<!doctype html><html lang="hu"><body style="margin:0;padding:24px;background:#090d1f;color:#f1f3ff;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;">
  <div style="max-width:460px;margin:0 auto;padding:24px;border-radius:16px;background:#101633;border:1px solid rgba(45,226,255,0.35);">
    <div style="font-size:13px;font-weight:700;letter-spacing:0.06em;color:#2de2ff;text-transform:uppercase;">🔔 SuliBell Biztonsági Ellenőrzés</div>
    <h1 style="margin:10px 0 6px;font-size:20px;color:#ffffff;">${label}</h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#cbd5e1;">
      A belépés befejezéséhez írd be az alábbi egyszer használatos, 6 számjegyű ellenőrző kódot:
    </p>
    <div style="margin:0 0 18px;padding:14px 18px;border-radius:12px;background:#070a18;border:1px solid rgba(57,255,122,0.45);text-align:center;font-size:32px;font-weight:800;letter-spacing:0.22em;color:#39ff7a;">
      ${code}
    </div>
    <p style="margin:0;font-size:12px;color:#94a3b8;">
      A kód 10 percig érvényes. Ha nem te próbáltál belépni, hagyd figyelmen kívül ezt az üzenetet, és módosítsd a PIN-kódodat / jelszavadat!
    </p>
  </div>
</body></html>`

  if (resendKey) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [toEmail],
        subject,
        html,
      }),
    })
    if (!res.ok) {
      const txt = await res.text().catch(() => '')
      if (res.status === 403 && /domain|verify|verified/i.test(txt)) {
        throw new Error('resend_domain_not_verified')
      }
      throw new Error('email_send_failed')
    }
    return
  }

  if (!smtpUser || !smtpPass) {
    throw new Error('smtp_not_configured')
  }

  const conn = await Deno.connectTls({ hostname: 'smtp.gmail.com', port: 465 })
  const encoder = new TextEncoder()
  const decoder = new TextDecoder()
  let buf = ''

  const readResp = async (): Promise<{ code: number; text: string }> => {
    while (true) {
      const lines = buf.split('\r\n')
      for (let i = 0; i < lines.length - 1; i++) {
        const line = lines[i]
        if (/^\d{3} /.test(line)) {
          const text = lines.slice(0, i + 1).join('\n')
          buf = lines.slice(i + 1).join('\r\n')
          return { code: Number(line.slice(0, 3)), text }
        }
      }
      const chunk = new Uint8Array(4096)
      const n = await conn.read(chunk)
      if (n === null) throw new Error('smtp_eof')
      buf += decoder.decode(chunk.subarray(0, n))
    }
  }

  const sendCmd = async (cmd: string, expected: number[]) => {
    await conn.write(encoder.encode(cmd + '\r\n'))
    const r = await readResp()
    if (!expected.includes(r.code)) {
      throw new Error(`smtp_error_${r.code}`)
    }
    return r
  }

  try {
    const greet = await readResp()
    if (greet.code !== 220) throw new Error(`smtp_greet_${greet.code}`)
    await sendCmd('EHLO sulibell.com', [250])
    await sendCmd('AUTH LOGIN', [334])
    await sendCmd(toBase64Utf8(smtpUser), [334])
    await sendCmd(toBase64Utf8(smtpPass), [235])
    await sendCmd(`MAIL FROM:<${smtpUser}>`, [250])
    await sendCmd(`RCPT TO:<${toEmail}>`, [250, 251])
    await sendCmd('DATA', [354])

    const msg = [
      `From: SuliBell 2FA <${smtpUser}>`,
      `To: <${toEmail}>`,
      `Subject: =?UTF-8?B?${toBase64Utf8(subject)}?=`,
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      toBase64Utf8(html).replace(/(.{76})/g, '$1\r\n'),
      '.',
    ].join('\r\n')

    await sendCmd(msg, [250])
    await sendCmd('QUIT', [221]).catch(() => {})
  } finally {
    try { conn.close() } catch { /* ignore */ }
  }
}

function readKeyMap(envName: string): string {
  const raw = Deno.env.get(envName)
  if (!raw) return ''
  try {
    const map = JSON.parse(raw)
    if (map && typeof map === 'object') {
      if (typeof map.default === 'string' && map.default.trim()) return map.default.trim()
      const first = Object.values(map).find((v): v is string => typeof v === 'string' && v.trim().length > 0)
      if (first) return first.trim()
    }
  } catch { /* ignore */ }
  return ''
}
const getPublishableKey = () => readKeyMap('SUPABASE_PUBLISHABLE_KEYS') || Deno.env.get('SUPABASE_ANON_KEY') || ''
const getSecretKey = () => readKeyMap('SUPABASE_SECRET_KEYS') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  try {
    const body = await req.json()
    const action = String(body?.action ?? '').trim()
    const sbUrl = Deno.env.get('SUPABASE_URL')!
    const sbAnon = getPublishableKey()
    const sbService = getSecretKey()
    const svc = createClient(sbUrl, sbService)

    if (action === 'profile_login_start' || action === 'profile_adopt_start') {
      const schoolId = String(body?.school_id ?? '').trim()
      const name = String(body?.name ?? '').trim()
      const pin = String(body?.pin ?? '').trim()
      if (!schoolId || !name || !pin) return reply({ ok: false, error: 'missing_fields' })

      const code = randomSixDigitCode()
      const mode = action === 'profile_adopt_start' ? 'adopt' : 'login'
      const { data, error } = await svc.rpc('svc_start_profile_2fa', {
        p_school: schoolId,
        p_name: name,
        p_pin: pin,
        p_code: code,
        p_mode: mode,
      })
      if (error || !data) return reply({ ok: false, error: error?.message ?? 'rpc_error' })
      if (data.ok !== true) return reply(data)

      try {
        await sendTwoFaEmail(String(data.email), code, mode === 'adopt' ? 'profile_adopt' : 'profile_login', String(data.player_name ?? name))
      } catch (mailErr: any) {
        return reply({ ok: false, error: mailErr?.message || 'email_send_failed' })
      }

      return reply({
        ok: true,
        challenge_id: data.challenge_id,
        masked_email: data.masked_email,
        player_name: data.player_name,
        needs_pin_upgrade: Boolean(data.needs_pin_upgrade),
      })
    }

    if (action === 'profile_verify') {
      const challengeId = String(body?.challenge_id ?? '').trim()
      const code = String(body?.code ?? '').trim()
      const newPin = body?.new_pin ? String(body.new_pin).trim() : null
      if (!challengeId || !code) return reply({ ok: false, error: 'missing_fields' })

      const { data, error } = await svc.rpc('svc_verify_profile_2fa', {
        p_challenge: challengeId,
        p_code: code,
        p_new_pin: newPin,
      })
      if (error || !data) return reply({ ok: false, error: error?.message ?? 'rpc_error' })
      return reply(data)
    }

    if (action === 'admin_login_start') {
      const email = String(body?.email ?? '').trim()
      const password = String(body?.password ?? '')
      if (!email || !password) return reply({ ok: false, error: 'missing_fields' })

      const ephem = createClient(sbUrl, sbAnon, { auth: { persistSession: false, autoRefreshToken: false } })
      const { data: signRes, error: signErr } = await ephem.auth.signInWithPassword({ email, password })
      if (signErr || !signRes?.user?.id || !signRes.user.email) {
        return reply({ ok: false, error: 'invalid_credentials' })
      }
      await ephem.auth.signOut({ scope: 'local' }).catch(() => {})

      const code = randomSixDigitCode()
      const { data, error } = await svc.rpc('svc_start_admin_2fa', {
        p_user_id: signRes.user.id,
        p_email: signRes.user.email,
        p_kind: 'admin_login',
        p_code: code,
      })
      if (error || !data) return reply({ ok: false, error: error?.message ?? 'rpc_error' })
      if (data.ok !== true) return reply(data)

      try {
        await sendTwoFaEmail(String(data.email), code, 'admin_login')
      } catch (mailErr: any) {
        return reply({ ok: false, error: mailErr?.message || 'email_send_failed' })
      }

      return reply({
        ok: true,
        challenge_id: data.challenge_id,
        masked_email: data.masked_email,
      })
    }

    if (action === 'admin_session_start') {
      const authHeader = req.headers.get('Authorization') ?? ''
      const userClient = createClient(sbUrl, sbAnon, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      })
      const { data: userRes, error: userErr } = await userClient.auth.getUser()
      if (userErr || !userRes?.user?.id || !userRes.user.email) {
        return reply({ ok: false, error: 'unauthorized' })
      }

      const code = randomSixDigitCode()
      const { data, error } = await svc.rpc('svc_start_admin_2fa', {
        p_user_id: userRes.user.id,
        p_email: userRes.user.email,
        p_kind: 'admin_session',
        p_code: code,
      })
      if (error || !data) return reply({ ok: false, error: error?.message ?? 'rpc_error' })
      if (data.ok !== true) return reply(data)

      try {
        await sendTwoFaEmail(String(data.email), code, 'admin_session')
      } catch (mailErr: any) {
        return reply({ ok: false, error: mailErr?.message || 'email_send_failed' })
      }

      return reply({
        ok: true,
        challenge_id: data.challenge_id,
        masked_email: data.masked_email,
      })
    }

    if (action === 'admin_verify') {
      const challengeId = String(body?.challenge_id ?? '').trim()
      const code = String(body?.code ?? '').trim()
      if (!challengeId || !code) return reply({ ok: false, error: 'missing_fields' })

      const headerSid = extractJwtSessionId(req.headers.get('Authorization'))
      const { data, error } = await svc.rpc('svc_verify_admin_2fa', {
        p_challenge: challengeId,
        p_code: code,
        p_session_id: headerSid,
      })
      if (error || !data) return reply({ ok: false, error: error?.message ?? 'rpc_error' })
      if (data.ok !== true) return reply(data)

      if (data.kind === 'admin_login') {
        const { data: linkRes, error: linkErr } = await svc.auth.admin.generateLink({
          type: 'magiclink',
          email: String(data.email),
        })
        const hashed = linkRes?.properties?.hashed_token
        if (linkErr || !hashed) {
          return reply({ ok: false, error: 'session_mint_failed' })
        }
        const ephem = createClient(sbUrl, sbAnon, { auth: { persistSession: false, autoRefreshToken: false } })
        const { data: otpRes, error: otpErr } = await ephem.auth.verifyOtp({
          token_hash: hashed,
          type: 'magiclink',
        })
        if (otpErr || !otpRes?.session?.access_token || !otpRes.session.refresh_token) {
          return reply({ ok: false, error: 'session_mint_failed' })
        }
        const newSid = extractJwtSessionId(`Bearer ${otpRes.session.access_token}`)
        if (newSid && data.user_id) {
          await svc.rpc('svc_mark_admin_session_2fa', {
            p_session_id: newSid,
            p_user_id: data.user_id,
          })
        }
        return reply({
          ok: true,
          access_token: otpRes.session.access_token,
          refresh_token: otpRes.session.refresh_token,
        })
      }

      return reply({ ok: true })
    }

    if (action === 'resend') {
      const challengeId = String(body?.challenge_id ?? '').trim()
      if (!challengeId) return reply({ ok: false, error: 'missing_fields' })

      const newCode = randomSixDigitCode()
      const { data, error } = await svc.rpc('svc_resend_2fa', {
        p_challenge: challengeId,
        p_new_code: newCode,
      })
      if (error || !data) return reply({ ok: false, error: error?.message ?? 'rpc_error' })
      if (data.ok !== true) return reply(data)

      try {
        await sendTwoFaEmail(String(data.email), newCode, String(data.kind ?? 'profile_login'))
      } catch (mailErr: any) {
        return reply({ ok: false, error: mailErr?.message || 'email_send_failed' })
      }

      return reply({
        ok: true,
        masked_email: data.masked_email,
      })
    }

    return reply({ ok: false, error: 'unknown_action' })
  } catch (err) {
    return reply({ ok: false, error: String(err) }, 500)
  }
})
