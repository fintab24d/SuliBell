// SuliBell <-> Discord Kétirányú Szinkronizációs Híd + Belépés/Kilépés Figyelő (Supabase Edge Function)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
}

const reply = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  })

const API = 'https://discord.com/api/v10'
const DEFAULT_GUILD = '1569090182802575571'
const SNAPSHOT_PREFIX = '__SULIBELL_MEMBERS_V1__:'

const getToken = () => (Deno.env.get('DISCORD_BOT_TOKEN') || '').trim()
const getGuild = () => (Deno.env.get('DISCORD_GUILD_ID') || DEFAULT_GUILD).trim()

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
const getSecretKey = () => readKeyMap('SUPABASE_SECRET_KEYS') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
function sbRestHeaders(key: string, extra?: Record<string, string>): Record<string, string> {
  const h: Record<string, string> = { apikey: key, ...(extra || {}) }
  if (!key.startsWith('sb_')) h.Authorization = `Bearer ${key}`
  return h
}

interface ChannelMap {
  infoCat?: string
  welcome?: string
  rules?: string
  joins?: string
  announcements?: string
  updates?: string
  music?: string
  musicName?: string
  ideas?: string
  bugs?: string
  logs?: string
  deployGit?: string
  studentRoleId?: string
  botRoleId?: string
  vipCat?: string
  vipInfo?: string
  vipChat?: string
  vipMusic?: string
  vipVoice?: string
  vipRoleId?: string
  staffRoleIds?: string[]
  fetchedAt: number
}

let cachedChannels: ChannelMap | null = null
let intentChecked = false

const KOFI_PREFIX = '__KOFI__:'
const PERM = {
  VIEW_CHANNEL: 1n << 10n,
  SEND_MESSAGES: 1n << 11n,
  EMBED_LINKS: 1n << 14n,
  ATTACH_FILES: 1n << 15n,
  READ_MESSAGE_HISTORY: 1n << 16n,
  ADD_REACTIONS: 1n << 6n,
  CONNECT: 1n << 20n,
  SPEAK: 1n << 21n,
  MANAGE_THREADS: 1n << 34n,
}
const pStr = (...bits: bigint[]) => bits.reduce((a, b) => a | b, 0n).toString()

interface KofiDonorEntry {
  id: string
  name: string
  amount: number
  currency: string
  discord?: string
  discord_user_id?: string
  vip_granted?: boolean
  vip_code_sent?: boolean
  message?: string
  date: string
}

const VIP_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function generateVipCode(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  let raw = ''
  for (let i = 0; i < 8; i++) {
    raw += VIP_CODE_ALPHABET[bytes[i] % VIP_CODE_ALPHABET.length]
  }
  return `SULI-${raw.slice(0, 4)}-${raw.slice(4, 8)}`
}

function resolveVipTier(amount: number, currency: string): 'standard' | 'top' {
  const cur = currency.toUpperCase()
  if (cur === 'HUF' || cur === 'FT') return amount >= 1500 ? 'top' : 'standard'
  if (cur === 'EUR' || cur === 'USD' || cur === 'GBP') return amount >= 5 ? 'top' : 'standard'
  return amount >= 1500 ? 'top' : 'standard'
}

/** Osztály kinyerése a Ko-fi üzenetből vagy névből (pl. "11.B", "10/A", "9c" -> "11.B"). */
function extractClassName(message?: string, donorName?: string): string | null {
  const src = `${message || ''} ${donorName || ''}`
  const m = src.match(/\b(9|10|11|12|13)\s*[./\- ]?\s*([a-zA-Z])\b/)
  if (!m) return null
  return `${m[1]}.${m[2].toUpperCase()}`
}

async function createVipCodeInSupabase(tier: 'standard' | 'top', maxUses = 2): Promise<string | null> {
  const sbUrl = Deno.env.get('SUPABASE_URL')
  const sbKey = getSecretKey()
  if (!sbUrl || !sbKey) return null
  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateVipCode()
    try {
      const res = await fetch(`${sbUrl}/rest/v1/vip_codes`, {
        method: 'POST',
        headers: sbRestHeaders(sbKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal',
        }),
        body: JSON.stringify({ code, max_uses: maxUses, used_count: 0, tier }),
      })
      if (res.ok) return code
    } catch {
      // retry on transient error
    }
  }
  return null
}

async function insertSupporterInSupabase(entry: {
  name: string
  className: string | null
  message?: string
  isTopTier: boolean
}): Promise<boolean> {
  const sbUrl = Deno.env.get('SUPABASE_URL')
  const sbKey = getSecretKey()
  if (!sbUrl || !sbKey) return false
  try {
    const res = await fetch(`${sbUrl}/rest/v1/supporters`, {
      method: 'POST',
      headers: sbRestHeaders(sbKey, {
        'Content-Type': 'application/json',
        Prefer: 'return=minimal',
      }),
      body: JSON.stringify({
        name: entry.name.slice(0, 60),
        class_name: entry.className,
        message: entry.message ? entry.message.slice(0, 220) : null,
        is_top_tier: entry.isTopTier,
        is_approved: true,
      }),
    })
    return res.ok
  } catch {
    return false
  }
}

async function sendVipCodeDm(
  userId: string,
  donorName: string,
  vipCode: string,
  tier: 'standard' | 'top'
): Promise<{ sent: boolean; error?: string }> {
  try {
    const dmCh = await discordApi('/users/@me/channels', 'POST', { recipient_id: userId })
    if (!dmCh?.id) return { sent: false, error: 'DM csatorna nem hozható létre' }
    const tierLabel = tier === 'top' ? '⭐ Top Támogató VIP' : '💎 Standard VIP'
    await discordApi(`/channels/${dmCh.id}/messages`, 'POST', {
      embeds: [
        {
          title: '👑 Megérkezett a SuliBell VIP kódod!',
          description:
            `Szia **${donorName}**! Hatalmas köszönet a Ko-fi támogatásodért! 💖\n\n` +
            `Itt az egyedi weboldali VIP kódod (**${tierLabel}**):\n` +
            `# \`${vipCode}\`\n\n` +
            `**Így aktiválhatod 10 másodperc alatt:**\n` +
            `1. Nyisd meg a **[www.sulibell.com](https://www.sulibell.com)** oldalt.\n` +
            `2. Kattints a fejlécben a **🔑** ikonra.\n` +
            `3. Másold be a fenti kódot, és élvezd az extra témákat, csengőhangokat, a **2 zene/szünet** keretet és a **👑 VIP Zenegép elsőbbséget**!\n\n` +
            `*(A kódot legfeljebb **2 eszközön** — pl. telefonon és gépen — tudod beváltani.)*`,
          color: tier === 'top' ? 0xffd700 : 0x39ff7a,
          footer: { text: 'SuliBell • Automatikus VIP kód kézbesítés' },
          timestamp: new Date().toISOString(),
        },
      ],
    })
    return { sent: true }
  } catch (e: any) {
    return { sent: false, error: String(e?.message || e) }
  }
}

interface KofiConfigPayload {
  url: string
  donors: KofiDonorEntry[]
}

async function getKofiConfigFromSupabase(): Promise<{ rowId?: string; schoolId?: string; config: KofiConfigPayload }> {
  const sbUrl = Deno.env.get('SUPABASE_URL')
  const sbKey = getSecretKey()
  const defaultCfg: KofiConfigPayload = { url: 'https://ko-fi.com/sulibell', donors: [] }
  if (!sbUrl || !sbKey) return { config: defaultCfg }
  try {
    const res = await fetch(`${sbUrl}/rest/v1/announcements?select=id,school_id,text&order=id.asc`, {
      headers: sbRestHeaders(sbKey)
    })
    if (!res.ok) return { config: defaultCfg }
    const rows = await res.json()
    let schoolId: string | undefined = rows[0]?.school_id
    if (!schoolId) {
      const sRes = await fetch(`${sbUrl}/rest/v1/schools?select=id&limit=1`, {
        headers: sbRestHeaders(sbKey)
      })
      if (sRes.ok) {
        const sRows = await sRes.json()
        schoolId = sRows[0]?.id
      }
    }
    const kofiRow = rows.find((r: any) => typeof r.text === 'string' && r.text.startsWith(KOFI_PREFIX))
    if (!kofiRow) return { schoolId, config: defaultCfg }
    const raw = JSON.parse(kofiRow.text.slice(KOFI_PREFIX.length))
    return {
      rowId: kofiRow.id,
      schoolId: kofiRow.school_id || schoolId,
      config: {
        url: typeof raw?.url === 'string' && raw.url.trim() ? raw.url.trim() : defaultCfg.url,
        donors: Array.isArray(raw?.donors) ? raw.donors : []
      }
    }
  } catch {
    return { config: defaultCfg }
  }
}

async function saveKofiConfigToSupabase(config: KofiConfigPayload, existingRowId?: string, schoolId?: string): Promise<boolean> {
  const sbUrl = Deno.env.get('SUPABASE_URL')
  const sbKey = getSecretKey()
  if (!sbUrl || !sbKey) return false
  const textPayload = `${KOFI_PREFIX}${JSON.stringify(config)}`
  try {
    if (existingRowId) {
      const res = await fetch(`${sbUrl}/rest/v1/announcements?id=eq.${existingRowId}`, {
        method: 'PATCH',
        headers: sbRestHeaders(sbKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        }),
        body: JSON.stringify({ text: textPayload })
      })
      return res.ok
    } else if (schoolId) {
      const res = await fetch(`${sbUrl}/rest/v1/announcements`, {
        method: 'POST',
        headers: sbRestHeaders(sbKey, {
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        }),
        body: JSON.stringify({ school_id: schoolId, text: textPayload, active_until: null })
      })
      return res.ok
    }
  } catch {
    // ignore
  }
  return false
}

async function runVipSetup(map: ChannelMap) {
  const guildId = getGuild()
  const me = await discordApi('/users/@me').catch(() => null)
  const botId = me?.id

  // 1. Ensure "💎 VIP Támogató" role exists
  if (!map.vipRoleId) {
    const createdRole = await discordApi(`/guilds/${guildId}/roles`, 'POST', {
      name: '💎 VIP Támogató',
      color: 0xfacc15,
      hoist: true,
      mentionable: true
    }).catch(() => null)
    if (createdRole?.id) {
      map.vipRoleId = createdRole.id
    }
  }

  const vipRoleId = map.vipRoleId
  const staffIds = map.staffRoleIds || []

  const vipPrivateOverwrites: any[] = [
    { id: guildId, type: 0, deny: pStr(PERM.VIEW_CHANNEL), allow: '0' }
  ]
  if (botId) {
    vipPrivateOverwrites.push({
      id: botId,
      type: 1,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES, PERM.EMBED_LINKS, PERM.READ_MESSAGE_HISTORY, PERM.CONNECT, PERM.SPEAK),
      deny: '0'
    })
  }
  if (vipRoleId) {
    vipPrivateOverwrites.push({
      id: vipRoleId,
      type: 0,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES, PERM.EMBED_LINKS, PERM.ATTACH_FILES, PERM.READ_MESSAGE_HISTORY, PERM.ADD_REACTIONS, PERM.CONNECT, PERM.SPEAK),
      deny: '0'
    })
  }
  for (const srId of staffIds) {
    vipPrivateOverwrites.push({
      id: srId,
      type: 0,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES, PERM.EMBED_LINKS, PERM.ATTACH_FILES, PERM.READ_MESSAGE_HISTORY, PERM.ADD_REACTIONS, PERM.CONNECT, PERM.SPEAK),
      deny: '0'
    })
  }

  const vipCategoryOverwrites = vipPrivateOverwrites

  const vipInfoOverwrites: any[] = [
    { id: guildId, type: 0, deny: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES), allow: '0' }
  ]
  if (botId) {
    vipInfoOverwrites.push({
      id: botId,
      type: 1,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES, PERM.EMBED_LINKS, PERM.READ_MESSAGE_HISTORY),
      deny: '0'
    })
  }
  if (vipRoleId) {
    vipInfoOverwrites.push({
      id: vipRoleId,
      type: 0,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.READ_MESSAGE_HISTORY, PERM.ADD_REACTIONS),
      deny: pStr(PERM.SEND_MESSAGES)
    })
  }
  for (const srId of staffIds) {
    vipInfoOverwrites.push({
      id: srId,
      type: 0,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES, PERM.EMBED_LINKS, PERM.READ_MESSAGE_HISTORY),
      deny: '0'
    })
  }

  const vipVoiceOverwrites: any[] = [
    { id: guildId, type: 0, deny: pStr(PERM.VIEW_CHANNEL, PERM.CONNECT, PERM.SPEAK), allow: '0' }
  ]
  if (botId) {
    vipVoiceOverwrites.push({
      id: botId,
      type: 1,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.CONNECT, PERM.SPEAK),
      deny: '0'
    })
  }
  if (vipRoleId) {
    vipVoiceOverwrites.push({
      id: vipRoleId,
      type: 0,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.CONNECT, PERM.SPEAK),
      deny: '0'
    })
  }
  for (const srId of staffIds) {
    vipVoiceOverwrites.push({
      id: srId,
      type: 0,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.CONNECT, PERM.SPEAK),
      deny: '0'
    })
  }

  // 2. Ensure "💎 VIP ZÓNA" category exists with strictly private permissions
  if (!map.vipCat) {
    const cat = await discordApi(`/guilds/${guildId}/channels`, 'POST', {
      name: '💎 VIP ZÓNA',
      type: 4,
      position: 2,
      permission_overwrites: vipCategoryOverwrites
    }).catch(() => null)
    if (cat?.id) {
      map.vipCat = cat.id
    }
  } else {
    await discordApi(`/channels/${map.vipCat}`, 'PATCH', {
      permission_overwrites: vipCategoryOverwrites
    }).catch(() => {})
  }

  // 3. Ensure "#🎁-vip-infó-és-fal" exists and has strict VIP-only view permissions
  if (!map.vipInfo && map.vipCat) {
    const ch = await discordApi(`/guilds/${guildId}/channels`, 'POST', {
      name: '🎁-vip-infó-és-fal',
      type: 0,
      parent_id: map.vipCat,
      topic: '☕ SuliBell Ko-fi támogatók dicsőségfala és VIP rang információk! Támogasd az oldalt, írd be a Discord neved, és automatikusan megkapod a 💎 VIP Támogató rangot!',
      permission_overwrites: vipInfoOverwrites
    }).catch(() => null)
    if (ch?.id) {
      map.vipInfo = ch.id
      await discordApi(`/channels/${ch.id}/messages`, 'POST', {
        embeds: [{
          title: '💎 SuliBell VIP Zóna & Ko-fi Támogatás',
          description: 'Köszönjük mindenkinek, aki támogatja a **SuliBell** fejlesztését és fenntartását! ☕💖\n\nA támogatók felkerülnek a **weboldal Támogatói Toplistájára**, valamint itt a Discordon megkapják az exkluzív **💎 VIP Támogató** rangot!',
          color: 0xfacc15,
          fields: [
            {
              name: '🎁 Mit ad a 💎 VIP Támogató rang?',
              value: '• **Kiemelt arany név** és külön kategória a taglistában\n• Hozzáférés a privát **#💎-vip-társalgó** és **🔊 VIP Társalgó** szobákhoz\n• Hozzáférés a **#👑-vip-zenekérés** szobához — az ide beküldött zenék **👑 VIP jelvénnyel és soron kívüli elsőbbséggel** szólnak a SuliBell zenegépében (admin jóváhagyás után), és a weboldalon szünetenként **2 zenét** is kérhetsz!\n• Megjelenés a SuliBell főoldali **🏆 Támogatói Toplistáján**'
            },
            {
              name: '⚡ Hogyan kapod meg automatikusan a rangot?',
              value: '1. Kattints a weboldalon a **„☕ Támogatás Ko-fi-n”** gombra.\n2. A támogatási üzenetbe (**Message**) írd bele a Discord felhasználónevedet (pl. `@felhasznalonev` vagy `discord: felhasznalonev`).\n3. A SuliBell bot a támogatás pillanatában **automatikusan ráteszi a 💎 VIP Támogató rangot** a fiókodra és kiírja a nevedet ide a dicsőségfalra!'
            }
          ],
          footer: { text: 'SuliBell • Ko-fi & Discord VIP rendszer' },
          timestamp: new Date().toISOString()
        }]
      }).catch(() => {})
    }
  } else if (map.vipInfo) {
    await discordApi(`/channels/${map.vipInfo}`, 'PATCH', {
      parent_id: map.vipCat,
      permission_overwrites: vipInfoOverwrites
    }).catch(() => {})
  }

  // 4. Ensure "#💎-vip-társalgó" exists
  if (!map.vipChat && map.vipCat) {
    const ch = await discordApi(`/guilds/${guildId}/channels`, 'POST', {
      name: '💎-vip-társalgó',
      type: 0,
      parent_id: map.vipCat,
      topic: '💎 Exkluzív VIP társalgó a SuliBell Ko-fi támogatóinak és a csapatnak.',
      permission_overwrites: vipPrivateOverwrites
    }).catch(() => null)
    if (ch?.id) {
      map.vipChat = ch.id
      await discordApi(`/channels/${ch.id}/messages`, 'POST', {
        embeds: [{
          title: '🥂 Üdv a VIP Társalgóban!',
          description: 'Ez a szoba kizárólag a **💎 VIP Támogató** ranggal rendelkezőknek és a SuliBell csapatnak látható. Köszönjük, hogy támogatod a SuliBell-t!',
          color: 0xfacc15
        }]
      }).catch(() => {})
    }
  } else if (map.vipChat) {
    await discordApi(`/channels/${map.vipChat}`, 'PATCH', {
      parent_id: map.vipCat,
      permission_overwrites: vipPrivateOverwrites
    }).catch(() => {})
  }

  // 5. Ensure "#👑-vip-zenekérés" exists
  if (!map.vipMusic && map.vipCat) {
    const ch = await discordApi(`/guilds/${guildId}/channels`, 'POST', {
      name: '👑-vip-zenekérés',
      type: 0,
      parent_id: map.vipCat,
      topic: '👑 VIP Zenekérés — az ide beküldött zenék 👑 VIP jelvénnyel és soron kívüli elsőbbséggel szólalnak meg jóváhagyás után!',
      permission_overwrites: vipPrivateOverwrites
    }).catch(() => null)
    if (ch?.id) {
      map.vipMusic = ch.id
      await discordApi(`/channels/${ch.id}/messages`, 'POST', {
        embeds: [{
          title: '👑 VIP Zenekérés (Elsőbbségi Lejátszás!)',
          description: 'Küldj be ide egy **YouTube**, **Spotify** vagy **SoundCloud** linket! A SuliBell automatikusan szinkronizálja a weboldalra **👑 VIP KÍVÁNSÁG** jelvénnyel, és admin jóváhagyás után **soron kívül, a sima kérések előtt** szólal meg!',
          color: 0xfacc15
        }]
      }).catch(() => {})
    }
  } else if (map.vipMusic) {
    await discordApi(`/channels/${map.vipMusic}`, 'PATCH', {
      parent_id: map.vipCat,
      permission_overwrites: vipPrivateOverwrites
    }).catch(() => {})
  }

  // 6. Ensure "🔊 VIP Társalgó" voice channel exists
  if (!map.vipVoice && map.vipCat) {
    const ch = await discordApi(`/guilds/${guildId}/channels`, 'POST', {
      name: '🔊 VIP Társalgó',
      type: 2,
      parent_id: map.vipCat,
      permission_overwrites: vipVoiceOverwrites
    }).catch(() => null)
    if (ch?.id) {
      map.vipVoice = ch.id
    }
  } else if (map.vipVoice) {
    await discordApi(`/channels/${map.vipVoice}`, 'PATCH', {
      parent_id: map.vipCat,
      permission_overwrites: vipVoiceOverwrites
    }).catch(() => {})
  }
}

/**
 * Minden szobát és kategóriát elrejt @everyone / Diák elől (csak a megadott staff rangoknak látható),
 * KIVÉVE a VIP Zónát (azt a runVipSetup kezeli), az alapokat (üdvözlő, szabályzat, közlemények, frissítések)
 * és a diák társalgókat.
 */
async function runChannelVisibilitySetup(map: ChannelMap): Promise<{ locked: string[]; keptPublic: string[] }> {
  const guildId = getGuild()
  const [chs, me]: [any[], any] = await Promise.all([
    discordApi(`/guilds/${guildId}/channels`),
    discordApi('/users/@me').catch(() => null),
  ])
  const botId = me?.id
  const staffIds = map.staffRoleIds || []

  if (staffIds.length === 0) {
    return { locked: [], keptPublic: [] }
  }

  const privateOverwrites: any[] = [
    { id: guildId, type: 0, deny: pStr(PERM.VIEW_CHANNEL), allow: '0' },
  ]
  if (map.studentRoleId) {
    privateOverwrites.push({
      id: map.studentRoleId,
      type: 0,
      deny: pStr(PERM.VIEW_CHANNEL),
      allow: '0',
    })
  }
  if (botId) {
    privateOverwrites.push({
      id: botId,
      type: 1,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES, PERM.EMBED_LINKS, PERM.READ_MESSAGE_HISTORY, PERM.CONNECT, PERM.SPEAK),
      deny: '0',
    })
  }
  for (const srId of staffIds) {
    privateOverwrites.push({
      id: srId,
      type: 0,
      allow: pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES, PERM.EMBED_LINKS, PERM.ATTACH_FILES, PERM.READ_MESSAGE_HISTORY, PERM.ADD_REACTIONS, PERM.CONNECT, PERM.SPEAK),
      deny: '0',
    })
  }

  const isAlwaysPrivate = (n: string) =>
    n.includes('napló') || n.includes('naplo') || n.includes('deploy') || n.includes('git') ||
    n.includes('belépés') || n.includes('belepes') || n.includes('kilépés') || n.includes('kilepes') ||
    n.includes('admin') || n.includes('staff') || n.includes('mod') || n.includes('log')

  const isBasicOrStudent = (c: any): boolean => {
    const n = String(c.name || '').toLowerCase()
    if (isAlwaysPrivate(n)) return false
    if (c.type === 4) {
      // Kategóriák: alap információk / diák / társalgó / közösség / általános maradhat látható
      return n.includes('információ') || n.includes('informacio') || n.includes('alap') ||
        n.includes('diák') || n.includes('diak') || n.includes('társalgó') || n.includes('tarsalgo') ||
        n.includes('közösség') || n.includes('kozosseg') || n.includes('általános') || n.includes('altalanos')
    }
    // Alapok (üdvözlő, szabályzat, közlemények, frissítések)
    if (
      n.includes('üdvözlő') || n.includes('udvozlo') || n.includes('welcome') ||
      n.includes('szabályzat') || n.includes('szabalyzat') || n.includes('rules') ||
      n.includes('közlemény') || n.includes('kozlemeny') || n.includes('announcement') ||
      n.includes('frissítés') || n.includes('frissites') || n.includes('update')
    ) return true
    // Diák társalgók (szöveges és hang)
    if (
      n.includes('társalgó') || n.includes('tarsalgo') ||
      n.includes('általános') || n.includes('altalanos') || n.includes('general') ||
      n.includes('csevegő') || n.includes('csevego') || n.includes('chat') ||
      n.includes('beszélgető') || n.includes('beszelgeto') ||
      n.includes('diák') || n.includes('diak')
    ) return true
    return false
  }

  const locked: string[] = []
  const keptPublic: string[] = []

  for (const c of chs) {
    const n = String(c.name || '').toLowerCase()
    // A VIP Zónát a runVipSetup kezeli
    if (n.includes('vip') || (map.vipCat && (c.id === map.vipCat || c.parent_id === map.vipCat))) {
      continue
    }
    if (isBasicOrStudent(c)) {
      keptPublic.push(c.name)
      continue
    }
    await discordApi(`/channels/${c.id}`, 'PATCH', {
      permission_overwrites: privateOverwrites,
    }).catch(() => {})
    locked.push(c.name)
  }

  return { locked, keptPublic }
}

function extractDiscordHint(message?: string, directDiscord?: string, fromName?: string): string {
  if (directDiscord && directDiscord.trim()) return directDiscord.trim().replace(/^@/, '')
  const msg = String(message || '')
  const m1 = msg.match(/discord\s*[:=\-]?\s*@?([a-zA-Z0-9_.]{2,32})/i)
  if (m1) return m1[1]
  const m2 = msg.match(/@([a-zA-Z0-9_.]{2,32})/)
  if (m2) return m2[1]
  const m3 = msg.match(/\b(\d{17,20})\b/)
  if (m3) return m3[1]
  return String(fromName || '').trim().replace(/^@/, '')
}

async function findAndGrantVipRole(
  chMap: ChannelMap,
  discordCandidate?: string,
  fallbackName?: string
): Promise<{ granted: boolean; userId?: string; username?: string; displayName?: string }> {
  const guildId = getGuild()
  const roleId = chMap.vipRoleId
  if (!roleId) return { granted: false }

  const candidates = [discordCandidate, fallbackName]
    .map(s => String(s || '').trim().replace(/^@/, ''))
    .filter(Boolean)

  if (candidates.length === 0) return { granted: false }

  const members: any[] = await discordApi(`/guilds/${guildId}/members?limit=1000`).catch(() => [])

  let matchedMember: any = null
  for (const cand of candidates) {
    const cl = cand.toLowerCase()
    matchedMember = members.find(m => {
      const u = m.user || {}
      return (
        u.id === cand ||
        String(u.username || '').toLowerCase() === cl ||
        String(u.global_name || '').toLowerCase() === cl ||
        String(m.nick || '').toLowerCase() === cl
      )
    })
    if (matchedMember) break
  }

  if (!matchedMember && candidates[0]) {
    const found: any[] = await discordApi(`/guilds/${guildId}/members/search?query=${encodeURIComponent(candidates[0])}&limit=5`).catch(() => [])
    if (Array.isArray(found) && found.length > 0) matchedMember = found[0]
  }

  if (!matchedMember?.user?.id) return { granted: false }

  const userId = matchedMember.user.id
  let granted = false
  try {
    await discordApi(`/guilds/${guildId}/members/${userId}/roles/${roleId}`, 'PUT')
    granted = true
  } catch {
    granted = false
  }
  return {
    granted,
    userId,
    username: matchedMember.user.username,
    displayName: matchedMember.nick || matchedMember.user.global_name || matchedMember.user.username
  }
}

async function handleKofiDonation(
  chMap: ChannelMap,
  payload: {
    id?: string
    name: string
    amount: number
    currency?: string
    discord?: string
    message?: string
    date?: string
  }
) {
  const donorName = String(payload.name || 'Névtelen támogató').trim() || 'Névtelen támogató'
  const amount = Math.max(0, Number(payload.amount) || 0)
  const currency = String(payload.currency || 'HUF').trim().toUpperCase() || 'HUF'
  const message = payload.message ? String(payload.message).trim().slice(0, 220) : undefined
  const date = payload.date || new Date().toISOString().slice(0, 10)
  const discordHint = extractDiscordHint(message, payload.discord, donorName)

  const vipRes = await findAndGrantVipRole(chMap, discordHint, donorName)

  // 1. Egyedi VIP kód generálása a Supabase `vip_codes` táblába + támogató felvétele a `supporters` táblába
  const vipTier = resolveVipTier(amount, currency)
  const className = extractClassName(message, donorName)
  const vipCode = await createVipCodeInSupabase(vipTier, 2)
  const supporterSaved = await insertSupporterInSupabase({
    name: donorName,
    className,
    message,
    isTopTier: vipTier === 'top',
  })

  // 2. Ha megvan a támogató Discord fiókja, automatikusan elküldjük a kódot privát üzenetben (DM)
  let dmSent = false
  let dmError: string | undefined
  if (vipCode && vipRes.userId) {
    const dmRes = await sendVipCodeDm(vipRes.userId, donorName, vipCode, vipTier)
    dmSent = dmRes.sent
    dmError = dmRes.error
  }

  const { rowId, schoolId, config } = await getKofiConfigFromSupabase()
  const existingIdx = config.donors.findIndex(d =>
    (vipRes.userId && d.discord_user_id === vipRes.userId) ||
    (discordHint && d.discord && d.discord.toLowerCase() === discordHint.toLowerCase()) ||
    d.name.toLowerCase() === donorName.toLowerCase()
  )

  if (existingIdx >= 0) {
    const prev = config.donors[existingIdx]
    const sameCurr = (prev.currency || 'HUF').toUpperCase() === currency
    config.donors[existingIdx] = {
      ...prev,
      amount: sameCurr ? Number(prev.amount || 0) + amount : amount,
      currency: sameCurr ? prev.currency : currency,
      discord: vipRes.username || discordHint || prev.discord,
      discord_user_id: vipRes.userId || prev.discord_user_id,
      vip_granted: vipRes.granted || prev.vip_granted,
      vip_code_sent: dmSent || prev.vip_code_sent,
      message: message || prev.message,
      date
    }
  } else {
    config.donors.push({
      id: payload.id || `kofi_${Date.now().toString(36)}`,
      name: donorName,
      amount,
      currency,
      discord: vipRes.username || discordHint || undefined,
      discord_user_id: vipRes.userId,
      vip_granted: vipRes.granted,
      vip_code_sent: dmSent,
      message,
      date
    })
  }

  const savedToDb = await saveKofiConfigToSupabase(config, rowId, schoolId)

  const amountText = currency === 'HUF' || currency === 'FT'
    ? `${Math.round(amount).toLocaleString('hu-HU')} Ft`
    : currency === 'EUR'
      ? `${amount} €`
      : currency === 'USD'
        ? `$${amount}`
        : `${amount} ${currency}`

  const vipMention = vipRes.userId ? `<@${vipRes.userId}>` : `**${donorName}**`
  const embed = {
    title: '☕ Új Ko-fi Támogatás érkezett! 💎',
    description: `Hatalmas köszönet ${vipMention} támogatónknak a SuliBell támogatásáért! 💖`,
    color: 0xfacc15,
    fields: [
      { name: '🏆 Támogató', value: donorName, inline: true },
      { name: '💰 Összeg', value: amountText, inline: true },
      {
        name: '💎 Discord VIP Rang',
        value: vipRes.granted && vipRes.userId
          ? `✅ Kiosztva: <@${vipRes.userId}>`
          : discordHint
            ? `⏳ Belépéskor automatikusan megkapja (${discordHint})`
            : '💎 VIP Toplista tag',
        inline: true
      },
      ...(message ? [{ name: '💬 Üzenet', value: `„${message}”` }] : [])
    ],
    footer: { text: 'SuliBell • Ko-fi Támogatói Rendszer' },
    timestamp: new Date().toISOString()
  }

  if (chMap.vipInfo) {
    await discordApi(`/channels/${chMap.vipInfo}/messages`, 'POST', {
      content: vipRes.userId ? `🎉 Köszönjük a támogatást, <@${vipRes.userId}>! Megkaptad a **💎 VIP Támogató** rangot!` : undefined,
      embeds: [embed]
    }).catch(() => {})
  }
  if (chMap.vipChat) {
    await discordApi(`/channels/${chMap.vipChat}/messages`, 'POST', {
      content: vipRes.userId ? `🥂 Üdvözöljük <@${vipRes.userId}>-t a VIP Társalgóban!` : `🥂 Új Ko-fi támogatónk érkezett: **${donorName}**!`,
      embeds: [embed]
    }).catch(() => {})
  }
  if (chMap.logs && vipCode) {
    await discordApi(`/channels/${chMap.logs}/messages`, 'POST', {
      embeds: [
        {
          title: '🔑 Automatikus Ko-fi VIP Kód Generálva',
          color: dmSent ? 0x39ff7a : 0xfacc15,
          fields: [
            { name: 'Támogató', value: className ? `${donorName} (${className})` : donorName, inline: true },
            { name: 'Összeg / Szint', value: `${amountText} • **${vipTier}**`, inline: true },
            { name: 'VIP Kód (2 használat)', value: `||\`${vipCode}\`||`, inline: true },
            {
              name: 'Discord DM kézbesítés',
              value: dmSent && vipRes.userId
                ? `✅ Elküldve privátban: <@${vipRes.userId}>`
                : vipRes.userId
                  ? `⚠️ DM sikertelen (<@${vipRes.userId}> — valószínűleg tiltva van nála a DM${dmError ? `: ${dmError.slice(0, 80)}` : ''}). Kézzel továbbítható!`
                  : `⏳ Nem található Discord fiók (${discordHint || 'nincs megadva'}) — belépéskor automatikusan megkapja, vagy kézzel átadható!`,
            },
          ],
          footer: { text: 'SuliBell • Admin VIP Kód Log (privát csatorna)' },
          timestamp: new Date().toISOString(),
        },
      ],
    }).catch(() => {})
  }

  return {
    ok: true,
    donor: donorName,
    className,
    amount,
    currency,
    vipTier,
    vipCodeGenerated: Boolean(vipCode),
    dmSent,
    supporterSaved,
    vipGranted: vipRes.granted,
    discordUserId: vipRes.userId,
    discordUsername: vipRes.username,
    savedToDb
  }
}
let memoryMembers: Record<string, { name: string; avatar?: string }> | null = null
let lastMemberCheckAt = 0
const ytTitleCache = new Map<string, string>()
const ytSearchCache = new Map<string, { ytId: string; title: string } | null>()

async function discordApi(path: string, method = 'GET', body?: unknown) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bot ${getToken()}`,
      'Content-Type': 'application/json',
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  if (res.status === 429) {
    const retry = await res.json().catch(() => ({ retry_after: 1.5 }))
    await new Promise(r => setTimeout(r, Math.ceil((retry.retry_after || 1.5) * 1000) + 150))
    return discordApi(path, method, body)
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '')
    throw new Error(`Discord API (${res.status} ${path}): ${errText}`)
  }
  if (res.status === 204) return null
  return res.json()
}

async function getChannelPins(channelId: string): Promise<any[]> {
  const tryRead = async (path: string) => {
    const res: any = await discordApi(path)
    if (Array.isArray(res)) return res
    if (Array.isArray(res?.items)) return res.items.map((i: any) => i?.message).filter(Boolean)
    return []
  }
  try {
    return await tryRead(`/channels/${channelId}/messages/pins`)
  } catch {
    return await tryRead(`/channels/${channelId}/pins`).catch(() => [])
  }
}

async function pinChannelMessage(channelId: string, messageId: string): Promise<boolean> {
  try {
    await discordApi(`/channels/${channelId}/messages/pins/${messageId}`, 'PUT')
    return true
  } catch {
    try {
      await discordApi(`/channels/${channelId}/pins/${messageId}`, 'PUT')
      return true
    } catch {
      return false
    }
  }
}

async function upsertBotGuideEmbed(
  channelId: string,
  matchFn: (m: any) => boolean,
  embed: Record<string, unknown>,
  shouldPin = true,
) {
  const [pins, latest, oldest]: [any[], any[], any[]] = await Promise.all([
    getChannelPins(channelId),
    discordApi(`/channels/${channelId}/messages?limit=25`).catch(() => []),
    discordApi(`/channels/${channelId}/messages?after=0&limit=15`).catch(() => []),
  ])

  const seen = new Set<string>()
  const allMsgs: any[] = []
  for (const m of [...pins, ...(Array.isArray(latest) ? latest : []), ...(Array.isArray(oldest) ? oldest : [])]) {
    if (!m?.id || seen.has(m.id)) continue
    seen.add(m.id)
    allMsgs.push(m)
  }

  const nonBotPins = pins
    .filter(m => !m.author?.bot)
    .map(m => ({ id: m.id, content: String(m.content || '').slice(0, 120) }))

  const existing = allMsgs.find(m => m.author?.bot && matchFn(m))
  let messageId = existing?.id as string | undefined
  let updated = false
  let created = false

  if (messageId) {
    await discordApi(`/channels/${channelId}/messages/${messageId}`, 'PATCH', {
      content: '',
      embeds: [embed],
    })
    updated = true
  } else {
    const posted = await discordApi(`/channels/${channelId}/messages`, 'POST', {
      embeds: [embed],
    })
    messageId = posted?.id
    created = Boolean(messageId)
  }

  const pinned = shouldPin && messageId ? await pinChannelMessage(channelId, messageId) : false
  return { messageId, updated, created, pinned, nonBotPins }
}

function buildWelcomeEmbed(map: ChannelMap) {
  return {
    title: '🔔 Üdvözlünk a SuliBell Discord szerverén!',
    description:
      'Üdv a **SuliBell** közösségében! 🚀\nEz a Discord szerver **élőben össze van kötve a SuliBell weboldallal** (`www.sulibell.com`) — az iskolai csengővel, visszaszámlálóval és a szüneti zenegéppel!',
    color: 0x2de2ff,
    fields: [
      {
        name: '⏱️ Mi mindent tud a SuliBell?',
        value:
          'Másodperc-pontos csengetési visszaszámláló, saját órarend-szűrő, **Fókusz mód és Zen óra** (teljes és húzható kis ablakban), **Mini-Aréna** játékok, **Tananyagok** (`/tananyagok`) és nyomtatható **Extrák** (`/extrak`).',
      },
      {
        name: '🎵 Élő Zenekérés a Szünetekre (07:40–15:30)',
        value: `Írj be egy zenecímet vagy YouTube-linket a <#${map.music || ''}> szobába, és a **SuliBell Bot** továbbítja a weboldal zenegépébe — **admin jóváhagyás után** érkezési sorrendben szólal meg mindenkinél a szünetben!`,
      },
      {
        name: '📢 Órarend-változások, Menza & Közlemények',
        value: `A <#${map.announcements || ''}> csatornában azonnal megjelenik minden új iskolai közlemény, elmaradó óra, helyettesítés, napi étlap és szavazás.`,
      },
      {
        name: '💡 Ötletek & 🐛 Hibajelentés',
        value: `Van egy jó ötleted a SuliBellhez, vagy hibát találtál? Írd meg a ${map.ideas ? `<#${map.ideas}>` : '**💡-ötletek-javaslatok**'} vagy ${map.bugs ? `<#${map.bugs}>` : '**🐛-hibajelentés**'} csatornába közvetlenül a fejlesztőknek!`,
      },
      {
        name: '🚪 Belépések és Kilépések',
        value: `A <#${map.joins || ''}> szobában követheted, ki csatlakozott a SuliBell közösséghez vagy ki lépett ki.`,
      },
    ],
    footer: { text: 'SuliBell • A te iskolád, a te ritmusod! 🔔' },
    timestamp: new Date().toISOString(),
  }
}

function buildRulesEmbed(map: ChannelMap) {
  return {
    title: '📜 SuliBell Szerver Szabályzat',
    description: 'Kérünk minden diákot és tanárt, hogy a jó közösségi hangulat érdekében tartsa be az alábbi alapvető szabályokat:',
    color: 0xff4fc3,
    fields: [
      {
        name: '1. Tisztelet & Közösség',
        value: 'Legyél tisztelettudó a diáktársaiddal, tanárokkal és a készítőkkel szemben. Tilos a zaklatás, gúnyolódás és személyeskedés.',
      },
      {
        name: '2. Nincs névtelen beküldés',
        value: 'Minden zenekéréshez és beküldéshez név tartozik. A Discordon küldött kérések automatikusan a felhasználóneveddel kerülnek át az oldalra.',
      },
      {
        name: '3. Káromkodás & 18+ tartalom tilalma',
        value: 'Ne küldj 18+ korhatáros, vulgáris vagy sértő szövegű dalt, képet és linket. Az oldalon automatikus szűrő fut; a szabályszegés kitiltással járhat.',
      },
      {
        name: '4. Megfelelő csatornahasználat',
        value: `• Zenét kizárólag a <#${map.music || ''}> (vagy VIP-ként a <#${map.vipMusic || ''}>) szobába küldj!\n• Ötleteket a ${map.ideas ? `<#${map.ideas}>` : '**💡-ötletek-javaslatok**'}, hibákat a ${map.bugs ? `<#${map.bugs}>` : '**🐛-hibajelentés**'} fórumba írj!`,
      },
      {
        name: '5. Nincs Spam / Flood',
        value: 'Ne spammeld tele a csatornákat értelmetlen üzenetekkel vagy kéretlen promócióval.',
      },
    ],
    footer: { text: 'A szabályok megszegése némítással vagy kitiltással járhat.' },
    timestamp: new Date().toISOString(),
  }
}

function buildMusicGuideEmbed(map: ChannelMap) {
  return {
    title: '🎵 Szüneti Zenekérés — Hogyan működik?',
    description:
      'Ebben a szobában tudsz zenét kérni az iskolai szünetekre! A **SuliBell Bot** figyeli az üzeneteidet, és automatikusan továbbítja a weboldal zenegépébe (`www.sulibell.com`).',
    color: 0xff4fc3,
    fields: [
      {
        name: '✍️ Hogyan küldj be zenét?',
        value: 'Írd be a **dal előadóját és címét** (pl. `Azahriah - Introvertált dal`) vagy illessz be egy **YouTube-linket**! Ha a bot 🎵 reakciót tesz rá, máris átkerült a weboldalra.',
      },
      {
        name: '⏱️ Mikor és milyen sorrendben szól?',
        value: '• A zenegép **07:40 és 15:30 között** működik a szünetekben.\n• A beküldött számok **admin jóváhagyás után**, érkezési sorrendben szólalnak meg (a **VIP** kérések soron kívül előre kerülnek).\n• A weboldalon egy ember egy szünetben **1 zenét** küldhet be (VIP-ként **2-t**).',
      },
      {
        name: '🚫 Mire figyelj?',
        value: `• Káromkodós, 18+ korhatáros vagy beágyazást tiltó dalokat a szűrő automatikusan kiszűri.\n• Ha **💎 VIP Támogató** vagy, használd a ${map.vipMusic ? `<#${map.vipMusic}>` : '**#👑-vip-zenekérés**'} szobát elsőbbségi lejátszásért!`,
      },
    ],
    footer: { text: 'SuliBell Zenegép • 07:40–15:30 • A te iskolád, a te ritmusod!' },
    timestamp: new Date().toISOString(),
  }
}

function buildVipInfoEmbed() {
  return {
    title: '💎 SuliBell VIP Zóna & Ko-fi Támogatás',
    description:
      'Köszönjük mindenkinek, aki támogatja a **SuliBell** fejlesztését és fenntartását! ☕💖\n\nA támogatók felkerülnek a **weboldal Támogatói Toplistájára**, valamint itt a Discordon megkapják az exkluzív **💎 VIP Támogató** rangot!',
    color: 0xfacc15,
    fields: [
      {
        name: '🎁 Mit ad a 💎 VIP Támogató rang?',
        value:
          '• **Kiemelt arany név** és külön kategória a taglistában\n• Hozzáférés a privát **#💎-vip-társalgó** és **🔊 VIP Társalgó** szobákhoz\n• Hozzáférés a **#👑-vip-zenekérés** szobához — az ide beküldött zenék **👑 VIP jelvénnyel és soron kívüli elsőbbséggel** szólnak a SuliBell zenegépében (admin jóváhagyás után), és a weboldalon szünetenként **2 zenét** is kérhetsz!\n• Megjelenés a SuliBell főoldali **🏆 Támogatói Toplistáján**',
      },
      {
        name: '⚡ Hogyan kapod meg automatikusan a rangot?',
        value:
          '1. Kattints a weboldalon a **„☕ Támogatás Ko-fi-n”** gombra.\n2. A támogatási üzenetbe (**Message**) írd bele a Discord felhasználónevedet (pl. `@felhasznalonev` vagy `discord: felhasznalonev`).\n3. A SuliBell bot a támogatás pillanatában **automatikusan ráteszi a 💎 VIP Támogató rangot** a fiókodra és kiírja a nevedet ide a dicsőségfalra!',
      },
    ],
    footer: { text: 'SuliBell • Ko-fi & Discord VIP rendszer' },
    timestamp: new Date().toISOString(),
  }
}

function buildVipMusicEmbed() {
  return {
    title: '👑 VIP Zenekérés (Elsőbbségi Lejátszás!)',
    description:
      'Küldj be ide egy **YouTube**, **Spotify** vagy **SoundCloud** linket (vagy előadó + dalcímet)! A SuliBell automatikusan szinkronizálja a weboldalra **👑 VIP KÍVÁNSÁG** jelvénnyel, és admin jóváhagyás után **soron kívül, a sima kérések előtt** szólal meg a szünetben (07:40–15:30)!',
    color: 0xfacc15,
    footer: { text: 'SuliBell VIP Zenegép • Szünetenként 2 kívánság a weboldalon is' },
    timestamp: new Date().toISOString(),
  }
}

async function runWelcomeAndJoinSetup(map: ChannelMap) {
  const guildId = getGuild()

  if (!map.joins) {
    const created = await discordApi(`/guilds/${guildId}/channels`, 'POST', {
      name: '🚪-belépések-kilépések',
      type: 0,
      parent_id: map.infoCat,
      position: 1,
      topic: 'SuliBell belépési és kilépési napló — itt látod, ki csatlakozott vagy lépett ki a szerverről.',
    })
    map.joins = created.id
  }

  if (map.joins) {
    await discordApi(`/guilds/${guildId}`, 'PATCH', {
      system_channel_id: map.joins,
      system_channel_flags: 0,
    }).catch(() => {})
  }

  if (map.welcome) {
    await discordApi(`/channels/${map.welcome}`, 'PATCH', {
      topic: '🔔 Üdvözlünk a SuliBell Discord szerverén! A te iskolád, a te ritmusod.',
    }).catch(() => {})

    await upsertBotGuideEmbed(
      map.welcome,
      m => Boolean(m.embeds?.[0]?.title?.includes('SuliBell')),
      buildWelcomeEmbed(map),
      true,
    )
  }

  if (map.joins) {
    const joinMsgs: any[] = await discordApi(`/channels/${map.joins}/messages?limit=5`).catch(() => [])
    if (joinMsgs.length === 0) {
      await discordApi(`/channels/${map.joins}/messages`, 'POST', {
        embeds: [
          {
            title: '🚪 SuliBell Belépések és Kilépések',
            description:
              'Ebben a csatornában a **SuliBell Bot** automatikusan jelzi, ha egy új diák **belép (🔔 Becsengettek!)** a szerverre, vagy ha valaki **kilép (🔕 Kicsengettek!)**.',
            color: 0x39ff7a,
            footer: { text: 'SuliBell Automatikus Tagfigyelő' },
          },
        ],
      }).catch(() => {})
    }
  }
}

async function refreshAllDiscordGuides(map: ChannelMap) {
  const guildId = getGuild()
  const results: Record<string, unknown> = {}

  if (map.welcome) {
    await discordApi(`/channels/${map.welcome}`, 'PATCH', {
      topic: '🔔 Üdvözlünk a SuliBell Discord szerverén! A te iskolád, a te ritmusod.',
    }).catch(() => {})
    results.welcome = await upsertBotGuideEmbed(
      map.welcome,
      m => Boolean(m.embeds?.[0]?.title?.includes('SuliBell')),
      buildWelcomeEmbed(map),
      true,
    )
  }

  if (map.rules) {
    await discordApi(`/channels/${map.rules}`, 'PATCH', {
      topic: '📜 A SuliBell szerver szabályzata — kérjük tartsd be!',
    }).catch(() => {})
    results.rules = await upsertBotGuideEmbed(
      map.rules,
      m => Boolean(m.embeds?.[0]?.title?.includes('Szabályzat')),
      buildRulesEmbed(map),
      true,
    )
  }

  if (map.announcements) {
    await discordApi(`/channels/${map.announcements}`, 'PATCH', {
      topic: '📢 Iskolai bejelentések, közlemények, újdonságok és órarend-információk — az ide írt képes közlemények az oldalon is megjelennek!',
    }).catch(() => {})
    results.announcements = { topicUpdated: true }
  }

  if (map.updates) {
    await discordApi(`/channels/${map.updates}`, 'PATCH', {
      topic: '🆕 A SuliBell weboldal legújabb fejlesztései és verziófrissítései.',
    }).catch(() => {})
    results.updates = { topicUpdated: true }
  }

  if (map.music) {
    await discordApi(`/channels/${map.music}`, 'PATCH', {
      topic: '🎵 Kérj zenét a szünetekre (07:40–15:30)! Írd be a dal címét vagy YouTube-linkjét — admin jóváhagyás után szól az oldalon!',
    }).catch(() => {})
    results.music = await upsertBotGuideEmbed(
      map.music,
      m => Boolean(m.embeds?.[0]?.title?.includes('Hogyan működik')),
      buildMusicGuideEmbed(map),
      true,
    )
  }

  if (map.vipInfo) {
    await discordApi(`/channels/${map.vipInfo}`, 'PATCH', {
      topic: '☕ SuliBell Ko-fi támogatók dicsőségfala és VIP rang információk! Támogasd az oldalt, írd be a Discord neved, és automatikusan megkapod a 💎 VIP Támogató rangot!',
    }).catch(() => {})
    results.vipInfo = await upsertBotGuideEmbed(
      map.vipInfo,
      m => Boolean(m.embeds?.[0]?.title?.includes('VIP Zóna')),
      buildVipInfoEmbed(),
      true,
    )
  }

  if (map.vipMusic) {
    await discordApi(`/channels/${map.vipMusic}`, 'PATCH', {
      topic: '👑 VIP Zenekérés — az ide beküldött zenék 👑 VIP jelvénnyel és soron kívüli elsőbbséggel szólalnak meg jóváhagyás után!',
    }).catch(() => {})
    results.vipMusic = await upsertBotGuideEmbed(
      map.vipMusic,
      m => Boolean(m.embeds?.[0]?.title?.includes('VIP Zenekérés')),
      buildVipMusicEmbed(),
      true,
    )
  }

  // Fórum csatornák (💡-ötletek-javaslatok és 🐛-hibajelentés)
  const activeRes: any = await discordApi(`/guilds/${guildId}/threads/active`).catch(() => ({ threads: [] }))
  const activeThreads: any[] = Array.isArray(activeRes?.threads) ? activeRes.threads : []

  if (map.ideas) {
    await discordApi(`/channels/${map.ideas}`, 'PATCH', {
      topic: '💡 Oszd meg az ötleteidet a SuliBell oldalhoz! Nyiss egy új bejegyzést a megfelelő címkével, támogasd mások ötletét 👍 reakcióval!',
    }).catch(() => {})
    const archived: any = await discordApi(`/channels/${map.ideas}/threads/archived/public`).catch(() => ({ threads: [] }))
    const allIdeaThreads = [...activeThreads.filter(t => t.parent_id === map.ideas), ...(Array.isArray(archived?.threads) ? archived.threads : [])]
    const guideThread = allIdeaThreads.find(t => /útmutató|beküldés/i.test(String(t.name || '')))
    const ideasGuideText = `👋 **Üdvözlünk a SuliBell Ötletbörzéjén!**\n\nEz a csatorna egy **Fórum**, ahol minden ötlet külön bejegyzésként jelenik meg, így könnyen áttekinthető és megbeszélhető!\n\n### 💡 Hogyan küldhetsz be új ötletet?\n1. Kattints az **Új bejegyzés** gombra a tetején.\n2. Adj egy rövid, kifejező **címet** az ötletednek (pl. *„Sötét/Világos téma kapcsoló”* vagy *„Új kvízkérdések”*).\n3. Válaszd ki a megfelelő **címkét** (✨ *Új funkció*, 🎵 *Zenegép*, 🎮 *Játék*, 🎨 *Design*, 📱 *Mobil*).\n4. Írd le részletesen az elképzelésedet!\n\n### 👍 Támogatás:\n- Ha tetszik egy diáktársad ötlete, reagálj a bejegyzésre 👍 vagy 🔥 emojival!\n- A legnépszerűbb ötleteket a fejlesztői csapat átnézi, és beépíti a következő frissítésbe a [www.sulibell.com](https://www.sulibell.com) oldalon!`
    if (guideThread?.id) {
      await discordApi(`/channels/${guideThread.id}/messages/${guideThread.id}`, 'PATCH', {
        content: ideasGuideText,
      }).catch(() => {})
      await discordApi(`/channels/${guideThread.id}`, 'PATCH', { flags: 1 << 1 }).catch(() => {})
      results.ideas = { topicUpdated: true, threadId: guideThread.id, updated: true }
    } else {
      results.ideas = { topicUpdated: true, updated: false }
    }
  }

  if (map.bugs) {
    const chObj: any = await discordApi(`/channels/${map.bugs}`).catch(() => null)
    const archived: any = await discordApi(`/channels/${map.bugs}/threads/archived/public`).catch(() => ({ threads: [] }))
    const allBugThreads = [...activeThreads.filter(t => t.parent_id === map.bugs), ...(Array.isArray(archived?.threads) ? archived.threads : [])]
    const guideThread = allBugThreads.find(t => /útmutató|hibajelent/i.test(String(t.name || '')))
    const bugGuideText = `🐛 **Üdvözlünk a SuliBell Hibajelentő Fórumán!**\n\nHa valami nem jól működik a **SuliBell** weboldalon (\`www.sulibell.com\`), itt tudod jelezni közvetlenül a fejlesztőknek!\n\n### ✍️ Mit érdemes beleírni?\n1. **Hol történt?** (pl. Főoldal, Zenegép, Saját órarend, TV kijelző)\n2. **Mit csináltál éppen**, és mit láttál helyette?\n3. **Eszköz:** telefon vagy számítógép (ha tudsz, csatolj képernyőképet is)!\n\nA fejlesztők a címkékkel jelzik, ha vizsgálják (🔍) vagy már kijavították (✅) a hibát.`
    if (guideThread?.id) {
      await discordApi(`/channels/${guideThread.id}/messages/${guideThread.id}`, 'PATCH', {
        content: bugGuideText,
      }).catch(() => {})
      await discordApi(`/channels/${guideThread.id}`, 'PATCH', { flags: 1 << 1 }).catch(() => {})
      results.bugs = { threadId: guideThread.id, updated: true }
    } else {
      const firstTag = Array.isArray(chObj?.available_tags) ? chObj.available_tags[0]?.id : undefined
      const created = await discordApi(`/channels/${map.bugs}/threads`, 'POST', {
        name: '📌 Útmutató a hibajelentéshez',
        message: { content: bugGuideText },
        ...(firstTag ? { applied_tags: [firstTag] } : {}),
      }).catch(() => null)
      if (created?.id) {
        await discordApi(`/channels/${created.id}`, 'PATCH', { flags: 1 << 1 }).catch(() => {})
      }
      results.bugs = { threadId: created?.id, created: Boolean(created?.id) }
    }
  }

  return results
}

async function ensureIntentAndChannels(forceRefresh = false): Promise<ChannelMap> {
  if (!intentChecked) {
    intentChecked = true
    try {
      const app = await discordApi('/applications/@me')
      const wantedFlags = (1 << 15) | (1 << 19)
      if (app && typeof app.flags === 'number' && (app.flags & wantedFlags) !== wantedFlags) {
        await discordApi('/applications/@me', 'PATCH', {
          flags: app.flags | wantedFlags,
        })
      }
    } catch {
      // ignore
    }
  }

  if (!forceRefresh && cachedChannels && Date.now() - cachedChannels.fetchedAt < 5 * 60_000) {
    return cachedChannels
  }

  const guildId = getGuild()
  const [chs, roles]: [any[], any[]] = await Promise.all([
    discordApi(`/guilds/${guildId}/channels`),
    discordApi(`/guilds/${guildId}/roles`).catch(() => []),
  ])

  const map: ChannelMap = { fetchedAt: Date.now() }

  const staffRoleIds: string[] = []
  for (const r of roles) {
    const rn = String(r.name || '').toLowerCase()
    if (rn.includes('diák') || rn.includes('diak')) {
      map.studentRoleId = r.id
    }
    if (rn === 'bot' || rn === '🤖 bot' || rn === 'botok') {
      map.botRoleId = r.id
    }
    if (rn.includes('vip') || rn.includes('támogató') || rn.includes('tamogato')) {
      map.vipRoleId = r.id
    }
    if (rn.includes('dev') || rn.includes('fejleszt') || rn.includes('moderátor') || rn.includes('moderator') || rn.includes('admin') || rn.includes('főadmin') || rn.includes('foadmin') || rn.includes('tulajdonos') || rn.includes('owner') || rn.includes('staff')) {
      staffRoleIds.push(r.id)
    }
  }
  map.staffRoleIds = staffRoleIds

  for (const c of chs) {
    const n = String(c.name || '').toLowerCase()
    if (c.type === 4 && (n.includes('információ') || n.includes('informacio'))) {
      map.infoCat = c.id
    }
    if (c.type === 4 && n.includes('vip')) {
      map.vipCat = c.id
    }
    if (c.type === 2 && n.includes('vip')) {
      map.vipVoice = c.id
      continue
    }
    if (c.type === 15 && (n.includes('ötlet') || n.includes('otlet'))) {
      map.ideas = c.id
      continue
    }
    if (c.type === 15 && n.includes('hiba')) {
      map.bugs = c.id
      continue
    }
    if (c.type !== 0) continue
    if (n.includes('vip') && (n.includes('infó') || n.includes('info') || n.includes('fal'))) map.vipInfo = c.id
    else if (n.includes('vip') && (n.includes('társalgó') || n.includes('tarsalgo') || n.includes('chat'))) map.vipChat = c.id
    else if (n.includes('vip') && (n.includes('zene') || n.includes('zenekérés') || n.includes('zenekeres'))) map.vipMusic = c.id
    else if (n.includes('üdvözlő') || n.includes('udvozlo')) map.welcome = c.id
    else if (n.includes('szabályzat') || n.includes('szabalyzat')) map.rules = c.id
    else if (n.includes('belépés') || n.includes('belepes') || n.includes('kilépés')) map.joins = c.id
    else if (n.includes('közlemény') || n.includes('kozlemeny')) map.announcements = c.id
    else if (n.includes('frissítés') || n.includes('frissites')) map.updates = c.id
    else if (!n.includes('parancs') && !n.includes('tulajdonos') && !n.includes('moderátor') && !n.includes('moderator') && !n.includes('dev') && !n.includes('tanár') && !n.includes('tanar') && (n.includes('zenekérés') || n.includes('zenekeres') || n.includes('zene'))) {
      map.music = c.id
      map.musicName = `#${c.name}`
    }
    else if (n.includes('ötlet') || n.includes('otlet')) map.ideas = c.id
    else if (n.includes('hiba')) map.bugs = c.id
    else if (n.includes('napló') || n.includes('naplo')) map.logs = c.id
    else if (n.includes('deploy') || n.includes('git')) map.deployGit = c.id
  }

  // A csatornák, kategóriák és jogosultságok automatikus átírása kikapcsolva,
  // hogy a kézzel beállított Discord szerverstruktúra érintetlen maradjon.
  cachedChannels = map
  return map
}

async function checkMemberJoinsAndLeaves(chMap: ChannelMap) {
  if (!chMap.joins || Date.now() - lastMemberCheckAt < 12_000) return
  lastMemberCheckAt = Date.now()

  const guildId = getGuild()
  let members: any[] = []
  try {
    members = await discordApi(`/guilds/${guildId}/members?limit=1000`)
  } catch {
    return
  }
  if (!Array.isArray(members) || members.length === 0) return

  const currentMap: Record<string, { name: string; avatar?: string }> = {}
  let humanCount = 0

  for (const m of members) {
    const u = m.user
    if (!u) continue
    if (!u.bot) humanCount++
    const displayName = m.nick || u.global_name || u.username || 'Tag'
    const avatarUrl = u.avatar
      ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=128`
      : undefined
    currentMap[u.id] = { name: displayName, avatar: avatarUrl }
  }

  let prevMap = memoryMembers
  let snapshotMsgId: string | undefined

  if (chMap.logs) {
    const logMsgs: any[] = await discordApi(`/channels/${chMap.logs}/messages?limit=15`).catch(() => [])
    for (const lm of logMsgs) {
      if (lm.author?.bot && typeof lm.content === 'string' && lm.content.startsWith(SNAPSHOT_PREFIX)) {
        snapshotMsgId = lm.id
        if (!prevMap) {
          try {
            prevMap = JSON.parse(lm.content.slice(SNAPSHOT_PREFIX.length))
          } catch {
            prevMap = null
          }
        }
        break
      }
    }
  }

  let changed = false

  if (prevMap) {
    for (const [uid, info] of Object.entries(currentMap)) {
      if (!prevMap[uid]) {
        changed = true
        const memberObj = members.find((x: any) => x.user?.id === uid)
        const isBotUser = Boolean(memberObj?.user?.bot)
        if (isBotUser) {
          if (chMap.botRoleId) {
            discordApi(`/guilds/${guildId}/members/${uid}/roles/${chMap.botRoleId}`, 'PUT').catch(() => {})
          }
        } else if (chMap.studentRoleId) {
          discordApi(`/guilds/${guildId}/members/${uid}/roles/${chMap.studentRoleId}`, 'PUT').catch(() => {})
        }
        if (chMap.vipRoleId) {
          const uName = String(memberObj?.user?.username || '').toLowerCase()
          const gName = String(memberObj?.user?.global_name || '').toLowerCase()
          const dName = String(info.name || '').toLowerCase()
          getKofiConfigFromSupabase().then(({ rowId, schoolId, config }) => {
            const matchIdx = config.donors.findIndex(d => {
              const dh = String(d.discord || '').toLowerCase().replace(/^@/, '')
              const dn = String(d.name || '').toLowerCase()
              return d.discord_user_id === uid || (dh && (dh === uName || dh === gName || dh === dName)) || dn === uName || dn === dName
            })
            if (matchIdx >= 0) {
              discordApi(`/guilds/${guildId}/members/${uid}/roles/${chMap.vipRoleId}`, 'PUT').then(async () => {
                const dn = config.donors[matchIdx]
                dn.discord_user_id = uid
                dn.vip_granted = true
                if (!dn.vip_code_sent) {
                  const tier = resolveVipTier(Number(dn.amount) || 0, dn.currency || 'HUF')
                  const lateCode = await createVipCodeInSupabase(tier, 2)
                  if (lateCode) {
                    const dm = await sendVipCodeDm(uid, dn.name, lateCode, tier)
                    if (dm.sent) dn.vip_code_sent = true
                  }
                }
                saveKofiConfigToSupabase(config, rowId, schoolId).catch(() => {})
              }).catch(() => {})
            }
          }).catch(() => {})
        }
        await discordApi(`/channels/${chMap.joins}/messages`, 'POST', {
          embeds: [
            {
              title: '🔔 Becsengettek! Új tag csatlakozott!',
              description: `Üdvözlünk a **SuliBell** hivatalos Discord szerverén, <@${uid}> (**${info.name}**)! 🎓\nNézz körül a csatornákban, kérj zenét a szünetekre a <#${chMap.music || ''}> szobában, és érezd jól magad!`,
              color: 0x39ff7a,
              thumbnail: info.avatar ? { url: info.avatar } : undefined,
              footer: { text: `SuliBell Közösség • Diákok és tagok száma: ${humanCount} fő` },
              timestamp: new Date().toISOString(),
            },
          ],
        }).catch(() => {})
      }
    }

    for (const [uid, info] of Object.entries(prevMap)) {
      if (!currentMap[uid]) {
        changed = true
        await discordApi(`/channels/${chMap.joins}/messages`, 'POST', {
          embeds: [
            {
              title: '🔕 Kicsengettek! Egy tag kilépett',
              description: `**${info.name}** elhagyta a **SuliBell** Discord szervert. 👋`,
              color: 0xff4fc3,
              footer: { text: `SuliBell Közösség • Maradtunk: ${humanCount} fő` },
              timestamp: new Date().toISOString(),
            },
          ],
        }).catch(() => {})
      }
    }
  } else {
    changed = true
  }

  memoryMembers = currentMap

  if (changed && chMap.logs) {
    const payload = SNAPSHOT_PREFIX + JSON.stringify(currentMap)
    if (payload.length < 1950) {
      if (snapshotMsgId) {
        discordApi(`/channels/${chMap.logs}/messages/${snapshotMsgId}`, 'PATCH', { content: payload }).catch(() => {})
      } else {
        discordApi(`/channels/${chMap.logs}/messages`, 'POST', { content: payload }).catch(() => {})
      }
    }
  }
}

function extractYtId(text: string): string | undefined {
  const m = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/.exec(text)
  return m ? m[1] : undefined
}

async function fetchYtTitle(ytId: string): Promise<string | undefined> {
  if (ytTitleCache.has(ytId)) return ytTitleCache.get(ytId)
  try {
    const r = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${ytId}&format=json`)
    if (!r.ok) return undefined
    const j = await r.json()
    if (j?.title) {
      const t = String(j.title).trim().slice(0, 60)
      ytTitleCache.set(ytId, t)
      return t
    }
  } catch {
    // ignore
  }
  return undefined
}

async function searchYoutube(query: string): Promise<{ ytId: string; title: string } | null> {
  const q = query.trim()
  if (!q || q.length < 2) return null
  if (ytSearchCache.has(q.toLowerCase())) return ytSearchCache.get(q.toLowerCase()) ?? null
  try {
    const r = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`, {
      headers: { 'Accept-Language': 'hu-HU,hu;q=0.9,en-US;q=0.8,en;q=0.7' },
    })
    if (!r.ok) return null
    const html = await r.text()
    const m = /"videoId":"([a-zA-Z0-9_-]{11})"/.exec(html)
    if (!m) {
      ytSearchCache.set(q.toLowerCase(), null)
      return null
    }
    const ytId = m[1]
    const realTitle = (await fetchYtTitle(ytId)) || q.slice(0, 60)
    const res = { ytId, title: realTitle }
    ytSearchCache.set(q.toLowerCase(), res)
    return res
  } catch {
    return null
  }
}

function isProfane(text: string): boolean {
  if (!text) return false
  const norm = text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[@4]/g, 'a').replace(/[3]/g, 'e').replace(/[1!|]/g, 'i').replace(/[0]/g, 'o').replace(/[$5]/g, 's')
  const bad = ['fasz', 'geci', 'kurva', 'picsa', 'pina', 'ribanc', 'kocsog', 'seggfej', 'anyadat', 'fuck', 'bitch', 'cunt', 'dick', 'pussy', 'porn', 'xxx', 'hentai', 'nude', 'explicit', 'uncensored']
  return bad.some(w => norm.includes(w))
}

function hasExplicitTextMarker(text: string): boolean {
  if (!text) return false
  if (/\[\s*E\s*\]|\(\s*E\s*\)/.test(text)) return true
  if (/(?:^|[^\d])(?:18\s*\+|\+\s*18)(?:[^\d]|$)|🔞|\b(?:explicit|uncensored|unrated|korhat[aá]ros)\b|parental[\s_-]+advisory|age[\s_-]*restricted/i.test(text)) {
    return true
  }
  return isProfane(text)
}

function hasCleanVersionMarker(text: string): boolean {
  return /\b(clean|edited|radio\s+edit|clean\s+version|instrumental|karaoke|no\s+swear|tv\s+edit|family\s+friendly)\b/i.test(text || '')
}

function stripTitleNoise(raw: string): string {
  return (raw || '')
    .replace(/[–—]/g, '-')
    .replace(/[\(\[]\s*(?:(?:feat\.?|ft\.?|with|prod\.?)\b[^\)\]]*|official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?|visualizer)?|lyrics?|audio|music\s*video|visualizer|hd|4k|ncs\s*release)\s*[\)\]]/gi, '')
    .replace(/\s*\|\s*[^|]*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const META_STOP_WORDS = new Set(['official', 'video', 'music', 'audio', 'lyrics', 'lyric', 'hd', '4k', 'ncs', 'release', 'visualizer', 'feat', 'ft', 'topic', 'vevo', 'the'])

function normMetaStr(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’!]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter(w => w && !META_STOP_WORDS.has(w))
    .join(' ')
    .trim()
}

function cleanAuthorName(author: string): string {
  return (author || '')
    .replace(/\s*-\s*topic$/i, '')
    .replace(/\s*(?:vevo|official)$/i, '')
    .trim()
}

function parseArtistTrack(rawTitle: string, fallbackAuthor?: string): { artist: string; track: string; query: string } {
  const cleaned = stripTitleNoise(rawTitle)
  const sepIdx = cleaned.indexOf(' - ')
  let artist = ''
  let track = cleaned
  if (sepIdx > 0) {
    artist = cleaned.slice(0, sepIdx).trim()
    track = cleaned.slice(sepIdx + 3).trim()
  } else if (fallbackAuthor) {
    const auth = cleanAuthorName(fallbackAuthor)
    if (auth && !normMetaStr(cleaned).includes(normMetaStr(auth))) {
      artist = auth
    }
  }
  const query = artist ? `${artist} ${track}` : track
  return { artist, track, query: query.trim() }
}

function trackCandidateMatches(params: {
  candArtist: string
  candTrack: string
  targetArtistNorm: string
  targetTrackNorm: string
  fullQueryNorm: string
  isTopHit: boolean
}): boolean {
  const candTrackNorm = normMetaStr(stripTitleNoise(params.candTrack))
  const candArtistNorm = normMetaStr(cleanAuthorName(params.candArtist))
  if (!candTrackNorm || !params.targetTrackNorm) return false

  const artistOk = params.targetArtistNorm
    ? candArtistNorm.length >= 2 && (
        candArtistNorm.split(' ').some(w => w.length >= 2 && params.targetArtistNorm.split(' ').includes(w)) ||
        params.targetArtistNorm.includes(candArtistNorm) ||
        candArtistNorm.includes(params.targetArtistNorm)
      )
    : params.isTopHit

  if (candTrackNorm === params.targetTrackNorm && artistOk) return true
  if (params.fullQueryNorm && `${candArtistNorm} ${candTrackNorm}`.trim() === params.fullQueryNorm) return true
  return false
}

const explicitCheckCache = new Map<string, { ok: boolean; error?: string }>()

async function fetchYtDetails(ytId: string): Promise<{ blocked?: string; title?: string; author?: string }> {
  let oembedTitle: string | undefined
  let oembedAuthor: string | undefined

  try {
    const oeRes = await fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${ytId}&format=json`)
    if (oeRes.ok) {
      const oe = await oeRes.json()
      oembedTitle = String(oe?.title || '').trim()
      oembedAuthor = String(oe?.author_name || '').trim()
      if (oembedTitle) ytTitleCache.set(ytId, oembedTitle.slice(0, 60))
      if (hasExplicitTextMarker(oembedTitle) || hasExplicitTextMarker(oembedAuthor)) {
        return { blocked: `A YouTube-tartalom explicit vagy korhatáros jelölésű („${oembedTitle.slice(0, 42)}”).` }
      }
    }
  } catch {
    // ignore oembed error
  }

  try {
    const pRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: '2.20240101.00.00' } },
        videoId: ytId,
      }),
    })
    if (pRes.ok) {
      const pj = await pRes.json()
      const status = pj?.playabilityStatus?.status
      const reason = String(pj?.playabilityStatus?.reason || '')
      if (
        status === 'AGE_CHECK_REQUIRED' ||
        /\b(?:confirm your age|verify your age|age[\s-]*restricted|age restriction)\b/i.test(reason)
      ) {
        return { blocked: 'Ez a YouTube-tartalom 18+ korhatáros, ezért nem küldhető be!' }
      }
      if (pj?.microformat?.playerMicroformatRenderer?.isFamilySafe === false) {
        return { blocked: 'Ez a YouTube-tartalom korhatáros / nem családbarát besorolású.' }
      }
      const vdTitle = String(pj?.videoDetails?.title || oembedTitle || '').trim()
      const vdAuthor = String(pj?.videoDetails?.author || oembedAuthor || '').trim()
      if (hasExplicitTextMarker(vdTitle) || hasExplicitTextMarker(vdAuthor)) {
        return { blocked: `A YouTube-tartalom explicit jelölésű („${vdTitle.slice(0, 42)}”).` }
      }
      return { title: vdTitle || oembedTitle, author: vdAuthor || oembedAuthor }
    }
  } catch {
    // ignore player probe error
  }

  return { title: oembedTitle, author: oembedAuthor }
}

function collectYtmItems(node: unknown, out: Array<{ vid?: string; title: string; sub: string; explicit: boolean }>) {
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) {
    for (const item of node) collectYtmItems(item, out)
    return
  }
  const obj = node as Record<string, any>
  if (obj.musicResponsiveListItemRenderer) {
    const r = obj.musicResponsiveListItemRenderer
    const vid = r?.playlistItemData?.videoId
    const cols = Array.isArray(r?.flexColumns) ? r.flexColumns : []
    const getColText = (idx: number) =>
      (cols[idx]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [])
        .map((x: any) => x?.text || '')
        .join('')
        .trim()
    const explicit = JSON.stringify(r?.badges || []).includes('MUSIC_EXPLICIT_BADGE')
    out.push({ vid, title: getColText(0), sub: getColText(1), explicit })
    return
  }
  for (const val of Object.values(obj)) {
    collectYtmItems(val, out)
  }
}

async function checkMusicCatalogExplicit(params: {
  ytId?: string
  rawTitle: string
  ytAuthor?: string
}): Promise<{ explicit: boolean; error?: string }> {
  const parsed = parseArtistTrack(params.rawTitle, params.ytAuthor)
  const targetTrackNorm = normMetaStr(parsed.track)
  const targetArtistNorm = normMetaStr(parsed.artist)
  const fullQueryNorm = normMetaStr(parsed.query)
  if (!parsed.query || parsed.query.length < 2) return { explicit: false }

  const [ytmItems, dzTracks, itTracks] = await Promise.all([
    fetch('https://music.youtube.com/youtubei/v1/search?prettyPrint=false', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB_REMIX', clientVersion: '1.20240101.00.00' } },
        query: parsed.query,
        params: 'EgWKAQIIAWoMEAMQBBAJEAoQBRAV',
      }),
    })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        const list: Array<{ vid?: string; title: string; sub: string; explicit: boolean }> = []
        if (j) collectYtmItems(j, list)
        return list.slice(0, 6)
      })
      .catch(() => [] as Array<{ vid?: string; title: string; sub: string; explicit: boolean }>),

    fetch(`https://api.deezer.com/search?q=${encodeURIComponent(parsed.query)}&limit=5`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => (Array.isArray(j?.data) ? j.data : []))
      .catch(() => []),

    fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(parsed.query)}&entity=song&limit=5`)
      .then(r => (r.ok ? r.json() : null))
      .then(j => (Array.isArray(j?.results) ? j.results : []))
      .catch(() => []),
  ])

  if (params.ytId) {
    const exactVid = ytmItems.find(it => it.vid === params.ytId)
    if (exactVid) {
      if (exactVid.explicit) {
        return {
          explicit: true,
          error: `A „${exactVid.title}” Explicit [E] jelöléssel szerepel a YouTube Music kínálatában, így nem küldhető be!`,
        }
      }
      if (hasCleanVersionMarker(exactVid.title)) {
        return { explicit: false }
      }
    }
  }

  for (let i = 0; i < ytmItems.length; i++) {
    const it = ytmItems[i]
    if (!it.explicit || hasCleanVersionMarker(it.title)) continue
    if (
      trackCandidateMatches({
        candArtist: it.sub,
        candTrack: it.title,
        targetArtistNorm,
        targetTrackNorm,
        fullQueryNorm,
        isTopHit: i === 0,
      })
    ) {
      return {
        explicit: true,
        error: `A „${it.title}” Explicit [E] jelölésű zeneszám (YouTube Music), ezért nem küldhető be az iskolai lejátszólistába!`,
      }
    }
  }

  for (let i = 0; i < dzTracks.length; i++) {
    const d = dzTracks[i]
    const isExp = d?.explicit_lyrics === true || Number(d?.explicit_content_lyrics) === 1
    const dTitle = String(d?.title || d?.title_short || '')
    const dArtist = String(d?.artist?.name || '')
    if (!isExp || hasCleanVersionMarker(dTitle)) continue
    if (
      trackCandidateMatches({
        candArtist: dArtist,
        candTrack: dTitle,
        targetArtistNorm,
        targetTrackNorm,
        fullQueryNorm,
        isTopHit: i === 0,
      })
    ) {
      return {
        explicit: true,
        error: `A „${dArtist} – ${dTitle}” Explicit jelölésű zeneszám (Deezer), ezért nem küldhető be az iskolai lejátszólistába!`,
      }
    }
  }

  for (let i = 0; i < itTracks.length; i++) {
    const t = itTracks[i]
    const isExp = String(t?.trackExplicitness || '').toLowerCase() === 'explicit'
    const tTitle = String(t?.trackName || '')
    const tArtist = String(t?.artistName || '')
    if (!isExp || hasCleanVersionMarker(tTitle)) continue
    if (
      trackCandidateMatches({
        candArtist: tArtist,
        candTrack: tTitle,
        targetArtistNorm,
        targetTrackNorm,
        fullQueryNorm,
        isTopHit: i === 0,
      })
    ) {
      return {
        explicit: true,
        error: `A „${tArtist} – ${tTitle}” Explicit jelölésű zeneszám (Apple Music / iTunes), ezért nem küldhető be!`,
      }
    }
  }

  return { explicit: false }
}

async function checkMediaExplicit(params: {
  ytId?: string
  title?: string
  url?: string
}): Promise<{ ok: boolean; error?: string }> {
  const rawTitle = String(params.title || '').trim()
  const rawUrl = String(params.url || '').trim()
  const ytId = params.ytId ? String(params.ytId).trim() : undefined

  if (hasExplicitTextMarker(rawTitle)) {
    return { ok: false, error: 'Explicit vagy 18+ jelölésű zene nem küldhető be az iskolai szabályzat miatt!' }
  }
  if (rawUrl) {
    const cleanUrlWords = rawUrl.replace(/[_-]+/g, ' ')
    if (/\[\s*E\s*\]|\(\s*E\s*\)|18\+|🔞/i.test(rawUrl) || /\b(explicit|uncensored|unrated|nsfw|porn|hentai|korhataros)\b/i.test(cleanUrlWords)) {
      return { ok: false, error: 'A megadott link explicit vagy nem iskolabarát tartalomra utal.' }
    }
  }

  const cacheKey = `${ytId || ''}::${rawTitle.toLowerCase()}`
  const cached = explicitCheckCache.get(cacheKey)
  if (cached) return cached

  let resolvedTitle = rawTitle
  let resolvedAuthor: string | undefined

  if (ytId) {
    const yt = await fetchYtDetails(ytId)
    if (yt.blocked) {
      const res = { ok: false, error: yt.blocked }
      explicitCheckCache.set(cacheKey, res)
      return res
    }
    if (yt.title) resolvedTitle = yt.title
    resolvedAuthor = yt.author
  }

  if (!hasCleanVersionMarker(rawTitle) && !hasCleanVersionMarker(resolvedTitle)) {
    const cat = await checkMusicCatalogExplicit({
      ytId,
      rawTitle: resolvedTitle || rawTitle,
      ytAuthor: resolvedAuthor,
    })
    if (cat.explicit) {
      const res = { ok: false, error: cat.error }
      explicitCheckCache.set(cacheKey, res)
      return res
    }
  }

  const okRes = { ok: true }
  explicitCheckCache.set(cacheKey, okRes)
  return okRes
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  // Gyors, ezredmásodperces szerveridő végpont az összes kliens (PC, TV, telefon) pontos szinkronjához
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ ok: true, now: Date.now() }), {
      status: 200,
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    })
  }

  try {
    let body: any = {}
    if (req.method === 'POST') {
      const rawText = await req.text().catch(() => '')
      if (rawText) {
        const trimmed = rawText.trim()
        if (trimmed.startsWith('{')) {
          try { body = JSON.parse(trimmed) } catch { body = {} }
        } else {
          const params = new URLSearchParams(rawText)
          const dataStr = params.get('data')
          if (dataStr) {
            try { body = { action: 'kofi_webhook', kofi: JSON.parse(dataStr) } } catch { body = {} }
          }
        }
      }
    }
    if (body && typeof body.data === 'string' && body.data.trim().startsWith('{')) {
      try { body = { action: 'kofi_webhook', kofi: JSON.parse(body.data) } } catch {}
    } else if (body && (body.kofi_transaction_id || (body.from_name && body.amount !== undefined && !body.action))) {
      body = { action: 'kofi_webhook', kofi: body }
    }
    const action = body.action || 'sync'

    if (action === 'time') {
      return new Response(JSON.stringify({ ok: true, now: Date.now() }), {
        status: 200,
        headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    }

    if (action === 'check_media') {
      const result = await checkMediaExplicit({
        ytId: typeof body.ytId === 'string' ? body.ytId : undefined,
        title: typeof body.title === 'string' ? body.title : undefined,
        url: typeof body.url === 'string' ? body.url : undefined,
      })
      return reply(result)
    }

    let chMap = await ensureIntentAndChannels()

    if (action === 'setup_welcome') {
      await runWelcomeAndJoinSetup(chMap)
      chMap = await ensureIntentAndChannels(true)
      await checkMemberJoinsAndLeaves(chMap)
      return reply({ ok: true, chMap })
    }

    if (action === 'inspect_guild') {
      const guildId = getGuild()
      const [chs, roles]: [any[], any[]] = await Promise.all([
        discordApi(`/guilds/${guildId}/channels`),
        discordApi(`/guilds/${guildId}/roles`),
      ])
      return reply({
        ok: true,
        channels: chs.map((c: any) => ({ id: c.id, name: c.name, type: c.type, parent_id: c.parent_id })),
        roles: roles.map((r: any) => ({ id: r.id, name: r.name, position: r.position })),
      })
    }

    if (action === 'setup_extra_rooms') {
      const guildId = getGuild()
      const [guild, chs, me]: [any, any[], any] = await Promise.all([
        discordApi(`/guilds/${guildId}`),
        discordApi(`/guilds/${guildId}/channels`),
        discordApi('/users/@me').catch(() => null),
      ])

      const ownerId: string = String(guild?.owner_id || '')
      if (!ownerId) return reply({ ok: false, error: 'Nem sikerült lekérdezni a szerver tulajdonosát (owner_id).' }, 500)

      const publicCat = chs.find((c: any) => c.type === 4 && /társalg|közösség|diák|szórakoz/i.test(String(c.name || '')))
      const publicAllow = pStr(
        PERM.VIEW_CHANNEL,
        PERM.SEND_MESSAGES,
        PERM.EMBED_LINKS,
        PERM.ATTACH_FILES,
        PERM.READ_MESSAGE_HISTORY,
        PERM.ADD_REACTIONS,
      )
      const publicOverwrites = [
        { id: guildId, type: 0, allow: publicAllow, deny: '0' },
      ]

      const privateOverwrites: Array<{ id: string; type: number; allow: string; deny: string }> = [
        {
          id: guildId,
          type: 0,
          allow: '0',
          deny: pStr(PERM.VIEW_CHANNEL, PERM.CONNECT, PERM.SPEAK),
        },
        {
          id: ownerId,
          type: 1,
          allow: pStr(PERM.VIEW_CHANNEL, PERM.CONNECT, PERM.SPEAK),
          deny: '0',
        },
      ]
      if (me?.id && String(me.id) !== ownerId) {
        privateOverwrites.push({
          id: String(me.id),
          type: 1,
          allow: pStr(PERM.VIEW_CHANNEL, PERM.CONNECT),
          deny: '0',
        })
      }

      const desired = [
        {
          key: 'gaming',
          name: '🎮-gaming',
          type: 0,
          topic: '🎮 Nyilvános gaming szoba — játékok, csapatkeresés, beszélgetés',
          parent_id: publicCat?.id || undefined,
          permission_overwrites: publicOverwrites,
        },
        {
          key: 'meme',
          name: '😂-mémek',
          type: 0,
          topic: '😂 Nyilvános mém szoba — vicces képek, videók és sulis mémek',
          parent_id: publicCat?.id || undefined,
          permission_overwrites: publicOverwrites,
        },
        {
          key: 'owner_voice',
          name: '👑-tulajdonosi-hang',
          type: 2,
          parent_id: undefined,
          permission_overwrites: privateOverwrites,
        },
      ]

      const created: Array<{ key: string; id: string; name: string; type: number }> = []
      const existing: Array<{ key: string; id: string; name: string; type: number }> = []

      const normalizeName = (s: string) => String(s || '').toLowerCase().replace(/^[^\p{L}\p{N}]+/gu, '')

      for (const spec of desired) {
        const found = chs.find((c: any) =>
          c.type === spec.type &&
          (c.name === spec.name || normalizeName(c.name) === normalizeName(spec.name))
        )
        if (found) {
          existing.push({ key: spec.key, id: found.id, name: found.name, type: found.type })
          continue
        }
        const payload: Record<string, unknown> = {
          name: spec.name,
          type: spec.type,
          permission_overwrites: spec.permission_overwrites,
        }
        if (spec.topic) payload.topic = spec.topic
        if (spec.parent_id) payload.parent_id = spec.parent_id
        const ch = await discordApi(`/guilds/${guildId}/channels`, 'POST', payload)
        created.push({ key: spec.key, id: ch.id, name: ch.name, type: ch.type })
      }

      return reply({ ok: true, owner_id: ownerId, created, existing })
    }

    if (action === 'setup_music_room') {
      const guildId = getGuild()
      const chs: any[] = await discordApi(`/guilds/${guildId}/channels`)
      const publicCat = chs.find((c: any) => c.type === 4 && /társalg|közösség|diák|szórakoz/i.test(String(c.name || '')))
      const publicAllow = pStr(
        PERM.VIEW_CHANNEL,
        PERM.SEND_MESSAGES,
        PERM.EMBED_LINKS,
        PERM.ATTACH_FILES,
        PERM.READ_MESSAGE_HISTORY,
        PERM.ADD_REACTIONS,
      )
      const publicOverwrites = [
        { id: guildId, type: 0, allow: publicAllow, deny: '0' },
      ]

      let textCh = chs.find((c: any) => c.type === 0 && String(c.name || '').toLowerCase().includes('zene-parancs'))
      let createdText = false
      if (!textCh) {
        const payload: Record<string, unknown> = {
          name: '🎶-zene-parancsok',
          type: 0,
          topic: '🎶 Zenelejátszó bot parancsok — lépj be egy hangcsatornába, és írd ide a /play, !play vagy /playlist parancsokat!',
          permission_overwrites: publicOverwrites,
        }
        if (publicCat?.id) payload.parent_id = publicCat.id
        textCh = await discordApi(`/guilds/${guildId}/channels`, 'POST', payload)
        createdText = true
      }

      const existingMsgs: any[] = await discordApi(`/channels/${textCh.id}/messages?limit=10`).catch(() => [])
      const oldGuide = existingMsgs.find((m: any) => m.author?.bot && m.embeds?.[0]?.title?.includes('Zenelejátszó'))
      const guideEmbed = {
        title: '🎶 Zenelejátszó (Jockie Music) — Használati Útmutató',
        description:
          'Ebbe a szobába írd a zenelejátszó parancsokat! Előtte **lépj be bármelyik hangcsatornába** a szerveren, és a **Jockie Music** bot automatikusan csatlakozik hozzád.\n\n**Támogatott források:** 🟢 Spotify (dal, album, playlist) • 🍎 Apple Music • 🟠 SoundCloud • 🔴 YouTube • 🟣 Deezer',
        color: 0x6366f1,
        fields: [
          {
            name: '▶️ Lejátszás & Várólista',
            value: [
              '`m!play <dal vagy link>` *(vagy `/play`)* — Dal vagy teljes playlist elindítása / hozzáadása',
              '`m!queue` *(vagy `m!q`)* — Várólista megtekintése',
              '`m!np` — Éppen szóló dal adatai',
              '`m!lyrics` — Az aktuális dal szövege',
            ].join('\n'),
          },
          {
            name: '🎛️ Vezérlés',
            value: [
              '`m!skip` *(vagy `m!s`)* — Aktuális dal átugrása',
              '`m!pause` / `m!resume` — Szüneteltetés / folytatás',
              '`m!shuffle` — Várólista megkeverése',
              '`m!loop` — Ismétlés be- és kikapcsolása',
              '`m!volume <1-100>` — Hangerő állítása',
              '`m!stop` — Lejátszás leállítása és várólista törlése',
              '`m!leave` — Bot kiléptetése a hangcsatornából',
            ].join('\n'),
          },
          {
            name: '📃 Playlistek lejátszása',
            value:
              'Másold be bármelyik nyilvános **Spotify, Apple Music, SoundCloud vagy YouTube** playlist linkjét a `m!play <link>` parancs mögé, és a bot sorba rakja az összes dalt!',
          },
        ],
        footer: { text: 'Jockie Music • Írd be: m!help az összes parancsért' },
        timestamp: new Date().toISOString(),
      }

      if (oldGuide?.id) {
        await discordApi(`/channels/${textCh.id}/messages/${oldGuide.id}`, 'PATCH', {
          embeds: [guideEmbed],
        })
      } else {
        const guideMsg = await discordApi(`/channels/${textCh.id}/messages`, 'POST', {
          embeds: [guideEmbed],
        })
        if (guideMsg?.id) {
          await discordApi(`/channels/${textCh.id}/pins/${guideMsg.id}`, 'PUT').catch(() => {})
        }
      }

      return reply({
        ok: true,
        channel: { id: textCh.id, name: textCh.name, created: createdText },
        guideUpdated: Boolean(oldGuide?.id),
        guidePosted: !oldGuide?.id,
      })
    }

    if (action === 'setup_private_music_rooms') {
      const guildId = getGuild()
      const [guild, chs, roles, me]: [any, any[], any[], any] = await Promise.all([
        discordApi(`/guilds/${guildId}`),
        discordApi(`/guilds/${guildId}/channels`),
        discordApi(`/guilds/${guildId}/roles`),
        discordApi('/users/@me').catch(() => null),
      ])

      const ownerId = String(guild?.owner_id || '')
      const botTextAllow = pStr(
        PERM.VIEW_CHANNEL,
        PERM.SEND_MESSAGES,
        PERM.EMBED_LINKS,
        PERM.READ_MESSAGE_HISTORY,
        PERM.ADD_REACTIONS,
      )
      const denyView = pStr(PERM.VIEW_CHANNEL, PERM.SEND_MESSAGES)
      const jockieRole = roles.find((r: any) => String(r.name || '').toLowerCase().includes('jockie'))
      const studentRole = roles.find((r: any) => {
        const rn = String(r.name || '').toLowerCase()
        return rn.includes('diák') || rn.includes('diak')
      })

      const ensureStrictOverwrites = (allowedEntries: Array<{ id: string; type: number }>) => {
        const map = new Map<string, { id: string; type: number; allow: string; deny: string }>()
        map.set(guildId, { id: guildId, type: 0, allow: '0', deny: denyView })
        if (studentRole?.id) {
          map.set(studentRole.id, { id: studentRole.id, type: 0, allow: '0', deny: denyView })
        }
        for (const a of allowedEntries) {
          if (!a.id || a.id === guildId || a.id === studentRole?.id) continue
          map.set(a.id, { id: a.id, type: a.type, allow: botTextAllow, deny: '0' })
        }
        if (ownerId) {
          map.set(ownerId, { id: ownerId, type: 1, allow: botTextAllow, deny: '0' })
        }
        if (me?.id) {
          map.set(String(me.id), { id: String(me.id), type: 1, allow: botTextAllow, deny: '0' })
        }
        if (jockieRole?.id) {
          map.set(jockieRole.id, { id: jockieRole.id, type: 0, allow: botTextAllow, deny: '0' })
        }
        return Array.from(map.values())
      }

      const ownerVoice = chs.find((c: any) => c.type === 2 && String(c.name || '').toLowerCase().includes('tulajdonos'))
      const modVoice = chs.find((c: any) => c.type === 2 && /moder[aá]tor/i.test(String(c.name || '')))
      const devVoice = chs.find((c: any) => c.type === 2 && /\bdev\b/i.test(String(c.name || '')))
      const teacherVoice = chs.find((c: any) => c.type === 2 && /tan[aá]r/i.test(String(c.name || '')))

      const roleIdsMatching = (rx: RegExp) =>
        roles
          .filter((r: any) => rx.test(String(r.name || '')))
          .map((r: any) => ({ id: String(r.id), type: 0 }))

      const ownerOverwrites = ensureStrictOverwrites(roleIdsMatching(/tulajdonos|owner/i))
      const modOverwrites = ensureStrictOverwrites(roleIdsMatching(/moder[aá]tor|f[oő]admin|tulajdonos/i))
      const devOverwrites = ensureStrictOverwrites(roleIdsMatching(/dev|fejleszt|tulajdonos/i))
      const teacherOverwrites = ensureStrictOverwrites(roleIdsMatching(/tan[aá]r|tulajdonos/i))

      const specs = [
        {
          key: 'owner_music',
          name: '👑-tulajdonosi-zene',
          topic: '👑 Privát Jockie Music zene-parancs szoba a Tulajdonosi hangcsatornához.',
          parent_id: ownerVoice?.parent_id || undefined,
          overwrites: ownerOverwrites,
          voiceLabel: '👑-tulajdonosi-hang',
        },
        {
          key: 'mod_music',
          name: '🛡️-moderátori-zene',
          topic: '🛡️ Privát Jockie Music zene-parancs szoba a Moderátori hangcsatornához.',
          parent_id: modVoice?.parent_id || undefined,
          overwrites: modOverwrites,
          voiceLabel: modVoice?.name || 'Moderátori Szoba',
        },
        {
          key: 'dev_music',
          name: '💻-dev-zene',
          topic: '💻 Privát Jockie Music zene-parancs szoba a Dev hangcsatornához.',
          parent_id: devVoice?.parent_id || undefined,
          overwrites: devOverwrites,
          voiceLabel: devVoice?.name || 'Dev Meeting',
        },
        {
          key: 'teacher_music',
          name: '🎓-tanári-zene',
          topic: '🎓 Privát Jockie Music zene-parancs szoba a Tanári hangcsatornához.',
          parent_id: teacherVoice?.parent_id || undefined,
          overwrites: teacherOverwrites,
          voiceLabel: teacherVoice?.name || 'Tanári Szoba (Hang)',
        },
      ]

      const roleNameById = new Map<string, string>(roles.map((r: any) => [String(r.id), String(r.name || r.id)]))
      const results: Array<{ key: string; id: string; name: string; created: boolean; updatedPerms: boolean; allowed: string[]; denied: string[] }> = []
      const normalize = (s: string) => String(s || '').toLowerCase().replace(/^[^\p{L}\p{N}]+/gu, '')

      for (const sp of specs) {
        let ch = chs.find((c: any) => c.type === 0 && (c.name === sp.name || normalize(c.name) === normalize(sp.name)))
        let created = false
        let updatedPerms = false
        if (!ch) {
          const payload: Record<string, unknown> = {
            name: sp.name,
            type: 0,
            topic: sp.topic,
            permission_overwrites: sp.overwrites,
          }
          if (sp.parent_id) payload.parent_id = sp.parent_id
          ch = await discordApi(`/guilds/${guildId}/channels`, 'POST', payload)
          created = true
        } else {
          await discordApi(`/channels/${ch.id}`, 'PATCH', {
            permission_overwrites: sp.overwrites,
          })
          updatedPerms = true
        }

        const msgs: any[] = await discordApi(`/channels/${ch.id}/messages?limit=5`).catch(() => [])
        const hasGuide = msgs.some((m: any) => m.author?.bot && m.embeds?.[0]?.title?.includes('Jockie Music'))
        if (!hasGuide) {
          const guideMsg = await discordApi(`/channels/${ch.id}/messages`, 'POST', {
            embeds: [
              {
                title: `🎶 ${sp.name} (Jockie Music) — Használati Útmutató`,
                description:
                  `Privát zene-parancs szoba a **${sp.voiceLabel}** hangcsatornához!\nLépj be a hangcsatornába, majd írd ide a parancsokat.\n\n**Támogatott:** 🟢 Spotify • 🍎 Apple Music • 🟠 SoundCloud • 🔴 YouTube • 🟣 Deezer`,
                color: 0x6366f1,
                fields: [
                  {
                    name: '▶️ Lejátszás & Várólista',
                    value: [
                      '`m!play <dal vagy link>` *(vagy `/play`)* — Dal vagy playlist indítása',
                      '`m!queue` (`m!q`) — Várólista • `m!np` — Most szól • `m!lyrics` — Dalszöveg',
                    ].join('\n'),
                  },
                  {
                    name: '🎛️ Vezérlés',
                    value: [
                      '`m!skip` (`m!s`) — Átugrás • `m!pause` / `m!resume` — Szünet / folytatás',
                      '`m!shuffle` — Keverés • `m!loop` — Ismétlés • `m!volume <1-100>` — Hangerő',
                      '`m!stop` — Leállítás • `m!leave` — Kiléptetés',
                    ].join('\n'),
                  },
                ],
                footer: { text: 'Jockie Music • Írd be: m!help az összes parancsért' },
                timestamp: new Date().toISOString(),
              },
            ],
          }).catch(() => null)
          if (guideMsg?.id) {
            await discordApi(`/channels/${ch.id}/pins/${guideMsg.id}`, 'PUT').catch(() => {})
          }
        }

        results.push({
          key: sp.key,
          id: ch.id,
          name: ch.name,
          created,
          updatedPerms,
          allowed: sp.overwrites.filter((o: any) => o.allow !== '0').map((o: any) => o.type === 1 ? `user:${o.id}` : (roleNameById.get(o.id) || o.id)),
          denied: sp.overwrites.filter((o: any) => o.deny !== '0').map((o: any) => o.type === 1 ? `user:${o.id}` : (roleNameById.get(o.id) || o.id)),
        })
      }

      return reply({ ok: true, rooms: results })
    }

    if (action === 'setup_bot_role_and_bug_forum') {
      const guildId = getGuild()
      const [chs, roles, members]: [any[], any[], any[]] = await Promise.all([
        discordApi(`/guilds/${guildId}/channels`),
        discordApi(`/guilds/${guildId}/roles`),
        discordApi(`/guilds/${guildId}/members?limit=1000`),
      ])

      // 1. "🤖 Bot" rang létrehozása / keresése és kiosztása a botoknak Diák rang helyett
      let botRole = roles.find((r: any) => {
        const rn = String(r.name || '').toLowerCase()
        return rn === 'bot' || rn === '🤖 bot' || rn === 'botok'
      })
      let botRoleCreated = false
      if (!botRole) {
        botRole = await discordApi(`/guilds/${guildId}/roles`, 'POST', {
          name: '🤖 Bot',
          color: 0x5865f2,
          hoist: true,
          mentionable: false,
        })
        botRoleCreated = true
      }

      const studentRole = roles.find((r: any) => {
        const rn = String(r.name || '').toLowerCase()
        return rn.includes('diák') || rn.includes('diak')
      })

      const updatedBots: Array<{ id: string; username: string; addedBotRole: boolean; removedStudentRole: boolean }> = []
      for (const m of members) {
        if (!m.user?.bot) continue
        const uid = m.user.id
        const memberRoles: string[] = Array.isArray(m.roles) ? m.roles : []
        let addedBotRole = false
        let removedStudentRole = false

        if (botRole?.id && !memberRoles.includes(botRole.id)) {
          await discordApi(`/guilds/${guildId}/members/${uid}/roles/${botRole.id}`, 'PUT').catch(() => {})
          addedBotRole = true
        }
        if (studentRole?.id && memberRoles.includes(studentRole.id)) {
          await discordApi(`/guilds/${guildId}/members/${uid}/roles/${studentRole.id}`, 'DELETE').catch(() => {})
          removedStudentRole = true
        }
        updatedBots.push({ id: uid, username: m.user.username, addedBotRole, removedStudentRole })
      }

      // 2. Hibajelentés csatorna átalakítása Forum (type: 15) csatornává
      let bugForum = chs.find((c: any) => c.type === 15 && String(c.name || '').toLowerCase().includes('hiba'))
      const oldBugText = chs.find((c: any) => c.type === 0 && String(c.name || '').toLowerCase().includes('hiba'))
      const ideasForum = chs.find((c: any) => c.type === 15 && (String(c.name || '').toLowerCase().includes('ötlet') || String(c.name || '').toLowerCase().includes('otlet')))
      const communityCat = chs.find((c: any) => c.type === 4 && /diák|közösség|kozosseg/i.test(String(c.name || '')))

      let bugForumCreated = false
      let deletedOldTextId: string | undefined

      if (!bugForum) {
        const parentId = oldBugText?.parent_id || ideasForum?.parent_id || communityCat?.id || undefined
        const payload: Record<string, unknown> = {
          name: '🐛-hibajelentés',
          type: 15,
          topic: '🐛 Találtál egy hibát a SuliBellben? Nyiss itt egy új bejegyzést a leírással, és ha tudsz, csatolj képernyőképet is!',
          default_auto_archive_duration: 4320,
          available_tags: [
            { name: '🐞 Bug', moderated: false },
            { name: '📱 Mobil', moderated: false },
            { name: '💻 Asztali', moderated: false },
            { name: '✅ Javítva', moderated: true },
          ],
        }
        if (parentId) payload.parent_id = parentId
        if (oldBugText?.permission_overwrites) {
          payload.permission_overwrites = oldBugText.permission_overwrites
        }
        bugForum = await discordApi(`/guilds/${guildId}/channels`, 'POST', payload)
        bugForumCreated = true

        if (oldBugText?.id) {
          await discordApi(`/channels/${oldBugText.id}`, 'DELETE').catch(() => {})
          deletedOldTextId = oldBugText.id
        }
      }

      // Frissítsük az üdvözlő csatornát és a cache-t
      chMap = await ensureIntentAndChannels(true)
      await runWelcomeAndJoinSetup(chMap)

      return reply({
        ok: true,
        botRole: { id: botRole?.id, name: botRole?.name, created: botRoleCreated },
        updatedBots,
        bugForum: { id: bugForum?.id, name: bugForum?.name, created: bugForumCreated, deletedOldTextId },
      })
    }

    if (action === 'setup_forum_status_tags') {
      const guildId = getGuild()
      const [channels, roles]: [any[], any[]] = await Promise.all([
        discordApi(`/guilds/${guildId}/channels`),
        discordApi(`/guilds/${guildId}/roles`),
      ])

      const stripEmoji = (s: string) =>
        String(s || '')
          .replace(/^[\p{Extended_Pictographic}\p{Emoji_Presentation}\u200d\ufe0f\s]+/gu, '')
          .trim()
      const norm = (s: string) =>
        stripEmoji(s)
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/\s+/g, ' ')
          .trim()

      const forumSpecs = [
        {
          key: 'ideas',
          match: (ch: any) =>
            ch.id === '1569437160799609036' || /ötlet|otlet|javaslat/i.test(String(ch.name || '')),
          defaultReaction: { emoji_name: '👍' },
          statusTags: [
            { name: 'Megnézve', emoji_name: '👀' },
            { name: 'Tervben', emoji_name: '📋' },
            { name: 'Folyamatban', emoji_name: '🔨' },
            { name: 'Elkészült', emoji_name: '✅' },
            { name: 'Elutasítva', emoji_name: '❌' },
          ],
        },
        {
          key: 'bugs',
          match: (ch: any) =>
            ch.id === '1573047517497786428' || /hiba|bug/i.test(String(ch.name || '')),
          defaultReaction: { emoji_name: '👀' },
          statusTags: [
            { name: 'Vizsgálat alatt', emoji_name: '🔍' },
            { name: 'Tervben', emoji_name: '📋' },
            { name: 'Javítás alatt', emoji_name: '🔧' },
            { name: 'Javítva', emoji_name: '✅', aliases: ['javitva'] },
            { name: 'Nem reprodukálható', emoji_name: '🚫' },
          ],
        },
        {
          key: 'roadmap',
          match: (ch: any) =>
            ch.id === '1570134622891802677' || /roadmap|teendő|teendo/i.test(String(ch.name || '')),
          defaultReaction: { emoji_name: '🚀' },
          statusTags: [
            { name: 'Tervben', emoji_name: '📋', aliases: ['tervezett'] },
            { name: 'Folyamatban', emoji_name: '🔨' },
            { name: 'Tesztelés', emoji_name: '🧪' },
            { name: 'Elkészült', emoji_name: '✅', aliases: ['kesz', 'kész'] },
            { name: 'Halasztva', emoji_name: '⏸️' },
          ],
        },
      ]

      const isDev = (name: string) =>
        /tulajdonos|főadmin|foadmin|lead\s*dev|fejlesztő|fejleszto|\bdev\b/i.test(name)
      const isNonDev = (name: string) =>
        /diák|diak|tanár|tanar|vip|moderátor|moderator/i.test(name)

      const devRoles = roles.filter((r: any) => isDev(String(r.name || '')))
      const nonDevRoles = roles.filter(
        (r: any) => !isDev(String(r.name || '')) && (r.id === guildId || isNonDev(String(r.name || '')))
      )

      const updatedForums: any[] = []
      for (const ch of channels.filter((c: any) => c.type === 15)) {
        const cfg = forumSpecs.find((s) => s.match(ch))
        if (!cfg) continue

        const existing: any[] = Array.isArray(ch.available_tags) ? ch.available_tags : []
        const matchesSpec = (tagName: string, specs: typeof cfg.statusTags) => {
          const n = norm(tagName)
          return specs.find(
            (sp) => norm(sp.name) === n || (sp.aliases || []).some((a) => norm(a) === n)
          )
        }

        const topicTags = existing
          .filter((t) => !matchesSpec(t.name, cfg.statusTags))
          .map((t) => ({
            id: t.id,
            name: ((t.emoji_name || t.emoji_id) ? stripEmoji(t.name) || String(t.name) : String(t.name)).slice(0, 20),
            ...(t.emoji_id ? { emoji_id: t.emoji_id } : t.emoji_name ? { emoji_name: t.emoji_name } : {}),
            moderated: false,
          }))

        const usedIds = new Set<string>()
        const statusTags = cfg.statusTags.map((sp) => {
          const prev = existing.find((t) => !usedIds.has(t.id) && matchesSpec(t.name, [sp]))
          if (prev?.id) usedIds.add(prev.id)
          return {
            ...(prev?.id ? { id: prev.id } : {}),
            name: sp.name.slice(0, 20),
            emoji_name: sp.emoji_name,
            moderated: true,
          }
        })

        const owMap = new Map<string, { id: string; type: number; allow: bigint; deny: bigint }>()
        for (const ow of Array.isArray(ch.permission_overwrites) ? ch.permission_overwrites : []) {
          owMap.set(String(ow.id), {
            id: String(ow.id),
            type: Number(ow.type ?? 0),
            allow: BigInt(ow.allow || '0'),
            deny: BigInt(ow.deny || '0'),
          })
        }
        for (const r of devRoles) {
          const cur = owMap.get(r.id) || { id: r.id, type: 0, allow: 0n, deny: 0n }
          cur.allow = cur.allow | PERM.MANAGE_THREADS
          cur.deny = cur.deny & ~PERM.MANAGE_THREADS
          owMap.set(r.id, cur)
        }
        for (const r of nonDevRoles) {
          const cur = owMap.get(r.id) || { id: r.id, type: 0, allow: 0n, deny: 0n }
          cur.allow = cur.allow & ~PERM.MANAGE_THREADS
          cur.deny = cur.deny | PERM.MANAGE_THREADS
          owMap.set(r.id, cur)
        }

        const patched = await discordApi(`/channels/${ch.id}`, 'PATCH', {
          available_tags: [...topicTags, ...statusTags].slice(0, 20),
          default_reaction_emoji: cfg.defaultReaction,
          permission_overwrites: Array.from(owMap.values()).map((ow) => ({
            id: ow.id,
            type: ow.type,
            allow: ow.allow.toString(),
            deny: ow.deny.toString(),
          })),
        })

        updatedForums.push({
          id: patched.id,
          name: patched.name,
          key: cfg.key,
          tags: patched.available_tags || [],
        })
      }

      return reply({
        ok: true,
        devRoles: devRoles.map((r: any) => r.name),
        deniedRoles: nonDevRoles.map((r: any) => r.name),
        updatedForums,
      })
    }

    if (action === 'lock_soundboard_upload') {
      const guildId = getGuild()
      const roles: any[] = await discordApi(`/guilds/${guildId}/roles`)
      const CREATE_GUILD_EXPRESSIONS = 1n << 43n
      const MANAGE_GUILD_EXPRESSIONS = 1n << 30n
      const EXPR_MASK = CREATE_GUILD_EXPRESSIONS | MANAGE_GUILD_EXPRESSIONS

      const updated: Array<{ id: string; name: string; allowed: boolean; status: string }> = []

      for (const r of roles) {
        if (r.managed) continue
        const rn = String(r.name || '')
        const allowUpload = /tulajdonos|owner|dev|fejleszt|moder[aá]tor/i.test(rn)
        const curPerm = BigInt(r.permissions || '0')
        const nextPerm = allowUpload ? (curPerm | EXPR_MASK) : (curPerm & ~EXPR_MASK)

        if (nextPerm === curPerm) {
          updated.push({ id: r.id, name: rn, allowed: allowUpload, status: 'unchanged' })
          continue
        }
        try {
          await discordApi(`/guilds/${guildId}/roles/${r.id}`, 'PATCH', {
            permissions: nextPerm.toString(),
          })
          updated.push({ id: r.id, name: rn, allowed: allowUpload, status: 'updated' })
        } catch (err: any) {
          updated.push({ id: r.id, name: rn, allowed: allowUpload, status: `error: ${err?.message || 'failed'}` })
        }
      }

      return reply({ ok: true, roles: updated })
    }

    if (action === 'setup_vip') {
      await runVipSetup(chMap)
      chMap = await ensureIntentAndChannels(true)
      return reply({ ok: true, chMap })
    }

    if (action === 'inspect_info_messages') {
      const targets: Record<string, string | undefined> = {
        welcome: chMap.welcome,
        rules: chMap.rules,
        announcements: chMap.announcements,
        updates: chMap.updates,
        music: chMap.music,
        joins: chMap.joins,
        vipInfo: chMap.vipInfo,
        vipChat: chMap.vipChat,
        vipMusic: chMap.vipMusic,
      }
      const out: Record<string, unknown> = {}
      for (const [key, id] of Object.entries(targets)) {
        if (!id) continue
        const [ch, pinList, recent]: [any, any[], any] = await Promise.all([
          discordApi(`/channels/${id}`).catch(() => null),
          getChannelPins(id),
          discordApi(`/channels/${id}/messages?limit=10`).catch(() => []),
        ])
        const brief = (m: any) => ({
          id: m.id,
          bot: Boolean(m.author?.bot),
          pinned: Boolean(m.pinned),
          content: String(m.content || '').slice(0, 400),
          embeds: (m.embeds || []).map((e: any) => ({
            title: e.title,
            description: String(e.description || '').slice(0, 700),
            fields: (e.fields || []).map((f: any) => `${f.name}: ${String(f.value).slice(0, 300)}`),
          })),
        })
        out[key] = {
          id,
          name: ch?.name,
          topic: ch?.topic,
          pinned: pinList.map(brief),
          recent: (Array.isArray(recent) ? recent : []).map(brief),
        }
      }
      return reply({ ok: true, rooms: out })
    }

    if (action === 'refresh_all_guides') {
      const results = await refreshAllDiscordGuides(chMap)
      return reply({ ok: true, results })
    }

    if (action === 'lock_channels') {
      const res = await runChannelVisibilitySetup(chMap)
      chMap = await ensureIntentAndChannels(true)
      return reply({ ok: true, ...res })
    }

    if (action === 'grant_vip') {
      const discordHint = extractDiscordHint(body.message, body.discord, body.name)
      const vipRes = await findAndGrantVipRole(chMap, discordHint, body.name)
      if (body.announce && (chMap.vipInfo || chMap.vipChat)) {
        const res = await handleKofiDonation(chMap, {
          id: body.id,
          name: body.name || body.discord || 'Támogató',
          amount: Number(body.amount) || 0,
          currency: body.currency || 'HUF',
          discord: body.discord,
          message: body.message,
          date: body.date
        })
        return reply(res)
      }
      return reply({
        ok: true,
        vipGranted: vipRes.granted,
        discordUserId: vipRes.userId,
        discordUsername: vipRes.username,
        displayName: vipRes.displayName
      })
    }

    if (action === 'kofi_webhook') {
      const k = body.kofi || body
      const res = await handleKofiDonation(chMap, {
        id: k.kofi_transaction_id || k.message_id || k.id,
        name: k.from_name || k.name || 'Névtelen támogató',
        amount: parseFloat(String(k.amount ?? 0)) || 0,
        currency: k.currency || 'HUF',
        discord: k.discord_username || k.discord_userid || k.discord,
        message: k.message || '',
        date: k.timestamp ? String(k.timestamp).slice(0, 10) : new Date().toISOString().slice(0, 10)
      })
      return reply(res)
    }

    if (action === 'sync') {
      await checkMemberJoinsAndLeaves(chMap)

      const songs: any[] = []
      const announcements: any[] = []

      const musicSources = [
        ...(chMap.vipMusic ? [{ id: chMap.vipMusic, isVip: true }] : []),
        ...(chMap.music ? [{ id: chMap.music, isVip: false }] : [])
      ]

      for (const src of musicSources) {
        const msgs: any[] = await discordApi(`/channels/${src.id}/messages?limit=25`).catch(() => [])
        for (const m of msgs) {
          if (m.author?.bot) continue
          const rawContent = String(m.content || '').trim()
          if (!rawContent && (!m.embeds || !m.embeds.length)) continue
          if (rawContent.length < 2) continue

          let ytId = extractYtId(rawContent)
          let cleanTitle = rawContent.replace(/https?:\/\/\S+/g, '').replace(/^[-–—:\s]+|[-–—:\s]+$/g, '').trim()

          if (ytId && !cleanTitle) {
            cleanTitle = (await fetchYtTitle(ytId)) || `YouTube (${ytId})`
          } else if (!ytId && cleanTitle.length >= 3) {
            const found = await searchYoutube(cleanTitle)
            if (found) {
              ytId = found.ytId
              if (cleanTitle.length < 5) cleanTitle = found.title
            }
          }

          if (!cleanTitle || hasExplicitTextMarker(cleanTitle)) continue
          const senderName = (m.member?.nick || m.author?.global_name || m.author?.username || 'Diák').slice(0, 20)
          if (isProfane(senderName)) continue
          const expCheck = await checkMediaExplicit({ ytId, title: cleanTitle, url: rawContent })
          if (!expCheck.ok) continue

          let botReacted = false
          if (Array.isArray(m.reactions)) {
            for (const rc of m.reactions) {
              if (rc.me) {
                botReacted = true
                break
              }
            }
          }

          const reactEmoji = src.isVip ? '💎' : '🎵'
          if (!botReacted) {
            discordApi(`/channels/${src.id}/messages/${m.id}/reactions/${encodeURIComponent(reactEmoji)}/@me`, 'PUT').catch(() => {})
          }

          const createdMs = Date.parse(m.timestamp) || Date.now()
          const msgDay = new Date(createdMs).toLocaleDateString('sv-SE', { timeZone: 'Europe/Budapest' })

          songs.push({
            id: `dc-${m.id}`,
            day: msgDay,
            kind: 'music',
            title: cleanTitle.slice(0, 60),
            by: src.isVip ? `${senderName} 💎` : `${senderName} 💬`,
            ytId,
            votes: 1,
            vip: src.isVip,
            at: createdMs,
          })
        }
      }

const ANN_IMG_EXT_RE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i

function isAnnHttpsUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false
  const s = raw.trim()
  if (!s.startsWith('https://')) return false
  try {
    return new URL(s).protocol === 'https:'
  } catch {
    return false
  }
}

function isAnnDirectImageUrl(raw: string): boolean {
  if (!isAnnHttpsUrl(raw)) return false
  try {
    return ANN_IMG_EXT_RE.test(new URL(raw.trim()).pathname)
  } catch {
    return false
  }
}

function extractDiscordMessageImages(m: any): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  const push = (raw: unknown) => {
    if (out.length >= 6 || !isAnnHttpsUrl(raw)) return
    const url = raw.trim()
    if (seen.has(url)) return
    seen.add(url)
    out.push(url)
  }

  const collectFromObj = (obj: any) => {
    if (!obj || typeof obj !== 'object') return
    if (Array.isArray(obj.attachments)) {
      for (const att of obj.attachments) {
        if (!att || typeof att !== 'object') continue
        const url = isAnnHttpsUrl(att.url) ? att.url.trim() : isAnnHttpsUrl(att.proxy_url) ? att.proxy_url.trim() : ''
        if (!url) continue
        const ct = typeof att.content_type === 'string' ? att.content_type.toLowerCase() : ''
        let isImg = ct.startsWith('image/')
        if (!isImg && typeof att.filename === 'string' && ANN_IMG_EXT_RE.test(att.filename)) isImg = true
        if (!isImg && isAnnDirectImageUrl(url)) isImg = true
        if (!isImg && Number(att.width) > 0 && Number(att.height) > 0 && !ct.startsWith('video/')) isImg = true
        if (isImg) push(url)
      }
    }
    if (Array.isArray(obj.embeds)) {
      for (const emb of obj.embeds) {
        if (!emb || typeof emb !== 'object') continue
        if (isAnnHttpsUrl(emb?.image?.url)) push(emb.image.url)
        else if (isAnnHttpsUrl(emb?.image?.proxy_url)) push(emb.image.proxy_url)
        if (emb?.type === 'image' || emb?.type === 'gifv') {
          if (isAnnHttpsUrl(emb?.thumbnail?.url)) push(emb.thumbnail.url)
          else if (isAnnHttpsUrl(emb?.thumbnail?.proxy_url)) push(emb.thumbnail.proxy_url)
        }
      }
    }
    const stickers = Array.isArray(obj.sticker_items) ? obj.sticker_items : Array.isArray(obj.stickers) ? obj.stickers : []
    for (const st of stickers) {
      const id = st?.id ? String(st.id) : ''
      const fmt = Number(st?.format_type)
      if (id && (fmt === 1 || fmt === 2 || fmt === 4)) {
        push(`https://media.discordapp.net/stickers/${id}.${fmt === 4 ? 'gif' : 'png'}?size=320`)
      }
    }
    const txt = String(obj.content || '')
    for (const rawTok of txt.match(/https:\/\/\S+/gi) ?? []) {
      const cleaned = rawTok.replace(/[),.;!?]+$/, '')
      if (isAnnDirectImageUrl(cleaned)) push(cleaned)
    }
  }

  collectFromObj(m)
  if (Array.isArray(m?.message_snapshots)) {
    for (const snap of m.message_snapshots) {
      collectFromObj(snap?.message)
    }
  }
  return out
}

      if (chMap.announcements) {
        const msgs: any[] = await discordApi(`/channels/${chMap.announcements}/messages?limit=10`).catch(() => [])
        const sortedMsgs = [...msgs].sort((a, b) => (Date.parse(b?.timestamp) || 0) - (Date.parse(a?.timestamp) || 0))
        for (const m of sortedMsgs) {
          if (m.author?.bot) {
            if (String(m.embeds?.[0]?.title || '').includes('Új SuliBell közlemény')) break
            continue
          }
          const rawTxt = String(m.content || m.message_snapshots?.[0]?.message?.content || '').trim()
          const images = extractDiscordMessageImages(m)
          if (!rawTxt && images.length === 0) continue
          const createdMs = Date.parse(m.timestamp) || Date.now()
          if (Date.now() - createdMs > 7 * 86400_000) continue
          const author = m.member?.nick || m.author?.global_name || m.author?.username || 'Discord'
          const imgSet = new Set(images)
          const caption = rawTxt
            .split(/(\s+)/)
            .filter(tok => {
              if (!tok || /^\s+$/.test(tok)) return true
              const cleaned = tok.replace(/[),.;!?]+$/, '')
              return !imgSet.has(cleaned)
            })
            .join('')
            .replace(/[ \t]{2,}/g, ' ')
            .replace(/\n{3,}/g, '\n\n')
            .trim()
          announcements.push({
            id: `dc-ann-${m.id}`,
            text: caption ? `💬 ${caption}` : `💬 ${author} képet osztott meg`,
            caption,
            images,
            author,
            at: createdMs,
          })
          break
        }
      }

      return reply({
        ok: true,
        invite: 'https://discord.gg/uHhbhFB5rC',
        channels: {
          music: chMap.musicName,
        },
        songs,
        announcements,
      })
    }

    if (action === 'post') {
      const kind = String(body.kind || '')

      if (kind === 'jukebox') {
        const title = String(body.title || '').trim()
        const by = String(body.by || '').trim() || 'Diák'
        const ytId = body.ytId ? String(body.ytId).trim() : undefined
        const ytUrl = ytId ? `https://youtu.be/${ytId}` : undefined
        const targetCh = chMap.music

        if (targetCh) {
          await discordApi(`/channels/${targetCh}/messages`, 'POST', {
            embeds: [
              {
                title: '🎵 Zenekérés a SuliBell weboldalról!',
                description: ytUrl ? `**[${title}](${ytUrl})**\n🔗 ${ytUrl}` : `**${title}**`,
                color: 0xff4fc3,
                thumbnail: ytId ? { url: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` } : undefined,
                footer: { text: `Beküldte: ${by} • SuliBell Weboldal` },
                timestamp: new Date().toISOString(),
              },
            ],
          })
          return reply({ ok: true })
        }
      }

      if (kind === 'announcement' && chMap.announcements) {
        const text = String(body.text || '').trim()
        const until = body.until ? String(body.until).trim() : ''
        const firstImgUrl = (text.match(/https:\/\/\S+/gi) ?? [])
          .map(u => u.replace(/[),.;!?]+$/, ''))
          .find(u => isAnnDirectImageUrl(u))
        await discordApi(`/channels/${chMap.announcements}/messages`, 'POST', {
          embeds: [
            {
              title: '📢 Új SuliBell közlemény',
              description: text,
              color: 0x2de2ff,
              ...(firstImgUrl ? { image: { url: firstImgUrl } } : {}),
              footer: { text: until ? `Érvényes eddig: ${until} • SuliBell` : 'SuliBell Közlemény' },
              timestamp: new Date().toISOString(),
            },
          ],
        })
        return reply({ ok: true })
      }

      if (kind === 'alert' && chMap.announcements) {
        const text = String(body.text || '').trim()
        await discordApi(`/channels/${chMap.announcements}/messages`, 'POST', {
          content: '@everyone',
          embeds: [
            {
              title: '🚨 KIEMELT SULIBELL FIGYELMEZTETÉS / RIADÓ',
              description: `**${text}**`,
              color: 0xff3b5c,
              footer: { text: 'SuliBell Kiemelt Rendszerüzenet' },
              timestamp: new Date().toISOString(),
            },
          ],
        })
        return reply({ ok: true })
      }

      if (kind === 'change' && chMap.announcements) {
        const day = String(body.day || '')
        const lesson = String(body.lesson_label || '')
        const typeLabel = String(body.typeLabel || 'Változás')
        const text = String(body.text || '')
        await discordApi(`/channels/${chMap.announcements}/messages`, 'POST', {
          embeds: [
            {
              title: `🔔 Órarend-változás (${day})`,
              description: `**${typeLabel}**${lesson ? ` — \`${lesson}\`` : ''}${text ? `\n📝 ${text}` : ''}`,
              color: 0xffb02e,
              footer: { text: 'SuliBell Órarend' },
              timestamp: new Date().toISOString(),
            },
          ],
        })
        return reply({ ok: true })
      }

      if (kind === 'menu' && chMap.announcements) {
        const day = String(body.day || '')
        const text = String(body.text || '')
        await discordApi(`/channels/${chMap.announcements}/messages`, 'POST', {
          embeds: [
            {
              title: `🍽️ Napi étlap (${day})`,
              description: text,
              color: 0x39ff7a,
              footer: { text: 'SuliBell Menza' },
              timestamp: new Date().toISOString(),
            },
          ],
        })
        return reply({ ok: true })
      }

      if (kind === 'poll' && chMap.announcements) {
        const question = String(body.question || '')
        const options: string[] = Array.isArray(body.options) ? body.options : []
        await discordApi(`/channels/${chMap.announcements}/messages`, 'POST', {
          embeds: [
            {
              title: '📊 Új SuliBell szavazás indult!',
              description: `**${question}**\n\n` + options.map((o, i) => `${i + 1}️⃣ ${o}`).join('\n'),
              color: 0x8a5cff,
              footer: { text: 'Szavazz a SuliBell weboldalon!' },
              timestamp: new Date().toISOString(),
            },
          ],
        })
        return reply({ ok: true })
      }

      if (kind === 'version' && chMap.updates) {
        const version = String(body.version || '').trim()
        const note = String(body.note || body.text || '').trim()
        await discordApi(`/channels/${chMap.updates}/messages`, 'POST', {
          embeds: [
            {
              title: `🆕 Új SuliBell verzió jelent meg: v${version.replace(/^v/, '')}`,
              description: note ? `**Mi változott az oldalon?**\n${note}` : 'Új frissítés vált elérhetővé a SuliBell weboldalon!',
              color: 0x2de2ff,
              fields: [
                {
                  name: '🔖 Verziószám',
                  value: `\`v${version.replace(/^v/, '')}\``,
                  inline: true,
                },
                {
                  name: '🌐 Weboldal',
                  value: '[www.sulibell.com](https://www.sulibell.com)',
                  inline: true,
                },
              ],
              footer: { text: 'SuliBell Rendszerfrissítés • A te iskolád, a te ritmusod!' },
              timestamp: new Date().toISOString(),
            },
          ],
        })
        return reply({ ok: true })
      }

      if (kind === 'git' && chMap.deployGit) {
        const author = String(body.author || 'Fejlesztő')
        const message = String(body.message || 'Új kódmódosítás')
        const branch = String(body.branch || 'main')
        const url = body.url ? String(body.url) : 'https://github.com/fintab24d/SuliBell'
        const hash = body.hash ? String(body.hash).substring(0, 7) : ''
        const files = body.files ? String(body.files) : ''

        await discordApi(`/channels/${chMap.deployGit}/messages`, 'POST', {
          embeds: [
            {
              title: `🚀 Új commit érkezett a SuliBell repóba! [${branch}]`,
              url,
              description: `**${message}**`,
              color: 0x5865f2,
              fields: [
                { name: '👤 Szerző', value: author, inline: true },
                { name: '🌿 Ág (Branch)', value: `\`${branch}\``, inline: true },
                ...(hash ? [{ name: '🔖 Commit', value: `[\`${hash}\`](${url})`, inline: true }] : []),
                ...(files ? [{ name: '📁 Módosítások', value: files }] : []),
              ],
              footer: { text: 'SuliBell GitHub Repository • fintab24d/SuliBell' },
              timestamp: new Date().toISOString(),
            },
          ],
        })
        return reply({ ok: true })
      }

      if ((kind === 'bug' || kind === 'idea') && (kind === 'bug' ? chMap.bugs : chMap.ideas)) {
        const targetCh = kind === 'bug' ? chMap.bugs! : chMap.ideas!
        const title = String(body.title || '').trim().slice(0, 90)
        const details = String(body.details || '').trim().slice(0, 1000)
        const by = String(body.by || '').trim().slice(0, 45) || 'Névtelen diák'
        if (title.length < 3 || details.length < 5) {
          return reply(
            { ok: false, error: 'Adj meg legalább 3 karakteres címet és 5 karakteres leírást!' },
            400
          )
        }
        const isBug = kind === 'bug'
        const threadTitle = `${isBug ? '🐛' : '💡'} ${title}`.slice(0, 100)
        const embed = {
          title: `${isBug ? '🐛 Hibajelentés' : '💡 Ötlet / Javaslat'}: ${title}`,
          description: details,
          color: isBug ? 0xe63946 : 0xffd166,
          fields: [
            { name: '👤 Beküldő', value: by, inline: true },
            { name: '🌐 Forrás', value: 'SuliBell weboldal', inline: true },
          ],
          footer: { text: 'SuliBell Visszajelzés • Főoldal' },
          timestamp: new Date().toISOString(),
        }
        try {
          await discordApi(`/channels/${targetCh}/threads`, 'POST', {
            name: threadTitle,
            message: { embeds: [embed] },
          })
        } catch {
          await discordApi(`/channels/${targetCh}/messages`, 'POST', {
            embeds: [embed],
          })
        }
        return reply({ ok: true })
      }

      return reply({ ok: false, error: 'Ismeretlen cél vagy hiányzó csatorna' }, 400)
    }

    return reply({ ok: false, error: 'Ismeretlen művelet' }, 400)
  } catch (err: any) {
    return reply({ ok: false, error: err?.message || 'Szerverhiba' }, 500)
  }
})
