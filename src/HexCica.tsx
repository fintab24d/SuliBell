import { memo, useId } from 'react'

export type HexMood = 'wave' | 'read' | 'write' | 'radio' | 'soon' | 'think' | 'sleep'

export const HEX_MOOD_META: Record<HexMood, { icon: string; label: string; status: string }> = {
  wave: { icon: '👋', label: 'Integet', status: 'Szia! Kérdezz bátran!' },
  read: { icon: '📖', label: 'Olvas', status: 'Órán könyvet olvas' },
  write: { icon: '✏️', label: 'Ír', status: 'Órán füzetbe ír' },
  radio: { icon: '🎧', label: 'SuliDJ', status: 'Szól a SuliRádió!' },
  soon: { icon: '🔔', label: 'Csengő!', status: 'Mindjárt csengetnek!' },
  think: { icon: '🤔', label: 'Töpreng', status: 'Épp gondolkodik…' },
  sleep: { icon: '😴', label: 'Pihi', status: 'Szundikál egyet' },
}

export interface HexCicaProps {
  mood: HexMood
  size?: number
  badge?: boolean
  paused?: boolean
  className?: string
}

/**
 * Hex Cica – a SuliBell 2D vektoros kabalája és AI-asszisztense.
 * A fejhallgató kizárólag SuliRádió ('radio') módban látható rajta.
 */
const HexCica = memo(function HexCica({ mood, size = 56, badge = true, paused = false, className = '' }: HexCicaProps) {
  const uid = useId().replace(/:/g, '')
  const id = (name: string) => `${uid}-${name}`

  const isRadio = mood === 'radio'
  const isWave = mood === 'wave'
  const isRead = mood === 'read'
  const isWrite = mood === 'write'
  const isSoon = mood === 'soon'
  const isThink = mood === 'think'
  const isSleep = mood === 'sleep'

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 400 400"
      className={`hex-cica hex-mood-${mood}${paused ? ' hex-paused' : ''}${className ? ` ${className}` : ''}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id('badgeRing')} x1="40" y1="40" x2="360" y2="360" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2de2ff" />
          <stop offset="33%" stopColor="#39ff7a" />
          <stop offset="66%" stopColor="#ffb02e" />
          <stop offset="100%" stopColor="#ff4fc3" />
        </linearGradient>
        <linearGradient id={id('collarG')} x1="145" y1="220" x2="255" y2="220" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2de2ff" />
          <stop offset="35%" stopColor="#39ff7a" />
          <stop offset="68%" stopColor="#ffb02e" />
          <stop offset="100%" stopColor="#ff4fc3" />
        </linearGradient>
        <linearGradient id={id('bellOuterG')} x1="10" y1="210" x2="225" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00b7ff" />
          <stop offset="20%" stopColor="#00e64d" />
          <stop offset="38%" stopColor="#ffdd00" />
          <stop offset="52%" stopColor="#ff2e4c" />
          <stop offset="68%" stopColor="#e000ff" />
          <stop offset="84%" stopColor="#008cff" />
          <stop offset="100%" stopColor="#00e6ff" />
        </linearGradient>
        <linearGradient id={id('bellBottomG')} x1="10" y1="216" x2="225" y2="216" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00b7ff" />
          <stop offset="25%" stopColor="#3c4dff" />
          <stop offset="46%" stopColor="#00f05a" />
          <stop offset="58%" stopColor="#ff7a00" />
          <stop offset="72%" stopColor="#ff00a8" />
          <stop offset="100%" stopColor="#00b7ff" />
        </linearGradient>
        <linearGradient id={id('bellInnerG')} x1="25" y1="45" x2="210" y2="205" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffae00" />
          <stop offset="18%" stopColor="#ff1a6b" />
          <stop offset="38%" stopColor="#c400ff" />
          <stop offset="62%" stopColor="#008cff" />
          <stop offset="82%" stopColor="#00e69a" />
          <stop offset="100%" stopColor="#00c8ff" />
        </linearGradient>
        <linearGradient id={id('handleG')} x1="92" y1="36" x2="144" y2="10" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffae00" />
          <stop offset="50%" stopColor="#ff1f4b" />
          <stop offset="100%" stopColor="#ff00c8" />
        </linearGradient>
        <linearGradient id={id('arcG')} x1="186" y1="42" x2="222" y2="152" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ff009d" />
          <stop offset="28%" stopColor="#6b3bff" />
          <stop offset="56%" stopColor="#00c8ff" />
          <stop offset="80%" stopColor="#00e65c" />
          <stop offset="100%" stopColor="#ffc400" />
        </linearGradient>
        <linearGradient id={id('centerG')} x1="96" y1="108" x2="140" y2="148" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffb800" />
          <stop offset="35%" stopColor="#ff008c" />
          <stop offset="68%" stopColor="#009dff" />
          <stop offset="100%" stopColor="#00f05a" />
        </linearGradient>
        <linearGradient id={id('clapperG')} x1="90" y1="226" x2="144" y2="250" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#00e0ff" />
          <stop offset="32%" stopColor="#0077ff" />
          <stop offset="65%" stopColor="#ff009d" />
          <stop offset="100%" stopColor="#ff9900" />
        </linearGradient>

        {/* Valódi SuliBell logó harang-útvonalai */}
        <g id={id('bellShapes')}>
          <path
            id={id('s-outer')}
            d="M 101 34 C 101 17, 108 10, 117 10 C 126 10, 133 17, 133 34 C 169 40, 194 70, 194 114 L 194 146 C 194 166, 204 185, 221 198 C 225 201, 226 206, 225 211 C 224 215, 220 217, 215 217 L 19 217 C 14 217, 10 215, 9 211 C 8 206, 9 201, 13 198 C 30 185, 40 166, 40 146 L 40 114 C 40 70, 65 40, 101 34 Z"
          />
          <path
            id={id('s-inner')}
            d="M 117 48 C 156 48, 180 77, 180 116 L 180 148 C 180 169, 189 187, 204 200 C 206 201.8, 205 203.5, 202.5 203.5 L 31.5 203.5 C 29 203.5, 28 201.8, 30 200 C 45 187, 54 169, 54 148 L 54 116 C 54 77, 78 48, 117 48 Z"
          />
          <path
            id={id('s-arc')}
            d="M 183 45 L 189 40 C 192 38, 196 39, 198.5 42 C 219 72, 229 109, 225 147 C 224.5 151, 222 154, 218.5 155 L 211 157 C 207.5 158, 204.5 155, 205 151.5 C 209 116, 200 81, 182 53 C 180 50, 180.5 47, 183 45 Z"
          />
          <circle id={id('s-center')} cx="117" cy="128" r="19" />
          <rect id={id('s-t-top')} x="110.5" y="64" width="13" height="27" rx="6.5" />
          <rect id={id('s-t-bot')} x="110.5" y="165" width="13" height="27" rx="6.5" />
          <rect id={id('s-t-left')} x="61" y="121.5" width="27" height="13" rx="6.5" />
          <rect id={id('s-t-right')} x="146" y="121.5" width="27" height="13" rx="6.5" />
          <path
            id={id('s-clapper')}
            d="M 92 227 L 142 227 C 145 227, 146 230, 144.5 233 C 140 245, 129 252, 117 252 C 105 252, 94 245, 89.5 233 C 88 230, 89 227, 92 227 Z"
          />
        </g>

        <g id={id('sb-logo')}>
          <circle cx="0" cy="0" r="29" fill="#0b0d17" stroke="#ffb02e" strokeWidth="2.5" />
          <g transform="translate(-19.5, -21.5) scale(0.166)">
            <g fill="none" strokeWidth="14" strokeLinejoin="round" strokeLinecap="round">
              <use href={`#${id('s-outer')}`} stroke={`url(#${id('bellOuterG')})`} />
              <path d="M 101 34 C 101 17, 108 10, 117 10 C 126 10, 133 17, 133 34" stroke={`url(#${id('handleG')})`} />
              <line x1="16" y1="217" x2="218" y2="217" stroke={`url(#${id('bellBottomG')})`} />
              <use href={`#${id('s-inner')}`} stroke={`url(#${id('bellInnerG')})`} />
              <use href={`#${id('s-arc')}`} stroke={`url(#${id('arcG')})`} />
              <use href={`#${id('s-center')}`} stroke={`url(#${id('centerG')})`} />
              <use href={`#${id('s-t-top')}`} stroke="#00e640" />
              <use href={`#${id('s-t-bot')}`} stroke="#00e64d" />
              <use href={`#${id('s-t-left')}`} stroke="#3cff00" />
              <use href={`#${id('s-t-right')}`} stroke="#ff00d4" />
              <use href={`#${id('s-clapper')}`} stroke={`url(#${id('clapperG')})`} />
            </g>
            <g fill="none" stroke="#ffffff" strokeWidth="3.6" strokeLinejoin="round" strokeLinecap="round" opacity="0.95">
              <use href={`#${id('s-outer')}`} />
              <use href={`#${id('s-inner')}`} />
              <use href={`#${id('s-arc')}`} />
              <use href={`#${id('s-center')}`} />
            </g>
          </g>
        </g>

        {/* Közös 3-ujjú hátsó mancsok és test */}
        <g id={id('core-body')}>
          <rect x="148" y="216" width="104" height="114" rx="46" />
          <ellipse cx="168" cy="330" rx="22" ry="13" />
          <circle cx="155" cy="339" r="7.5" />
          <circle cx="168" cy="341" r="7.5" />
          <circle cx="181" cy="339" r="7.5" />
          <ellipse cx="232" cy="330" rx="22" ry="13" />
          <circle cx="219" cy="339" r="7.5" />
          <circle cx="232" cy="341" r="7.5" />
          <circle cx="245" cy="339" r="7.5" />
        </g>

        {/* Jobb pihenő kar (külső kézfej fehér!) */}
        <g id={id('rest-arm-right')}>
          <path d="M 242 236 C 266 244 274 268 264 282 C 254 294 238 286 236 266 Z" />
          <circle cx="246" cy="286" r="6.5" />
          <circle cx="255" cy="288" r="6.5" />
          <circle cx="263" cy="284" r="6.5" />
        </g>

        {/* Bal pihenő kar (csak alvásnál, külső kézfej fehér!) */}
        <g id={id('rest-arm-left')}>
          <path d="M 158 236 C 134 244 126 268 136 282 C 146 294 162 286 164 266 Z" />
          <circle cx="154" cy="286" r="6.5" />
          <circle cx="145" cy="288" r="6.5" />
          <circle cx="137" cy="284" r="6.5" />
        </g>

        {/* Egyesített integető / DJ kar forma (1 animált réteghez) */}
        <g id={id('raised-arm-l-shape')}>
          <rect x="92" y="232" width="60" height="24" rx="12" />
          <circle cx="93" cy="244" r="14" />
          <circle cx="80" cy="236" r="6.5" />
          <circle cx="77" cy="245" r="6.5" />
          <circle cx="83" cy="254" r="6.5" />
        </g>
        <g id={id('raised-arm-r-shape')}>
          <rect x="248" y="232" width="58" height="24" rx="12" />
          <circle cx="305" cy="244" r="14" />
          <circle cx="318" cy="236" r="6.5" />
          <circle cx="321" cy="245" r="6.5" />
          <circle cx="315" cy="254" r="6.5" />
        </g>
      </defs>

      {/* Jelvény-kör háttér */}
      {badge && (
        <circle
          cx="200"
          cy="200"
          r="176"
          fill="#12172b"
          stroke={`url(#${id('badgeRing')})`}
          strokeWidth="5"
          opacity="0.96"
        />
      )}

      {/* Különböző háttér-díszek hangulat szerint */}
      {isWave && (
        <>
          <polygon className="hc-star" points="74,94 78,104 88,108 78,112 74,122 70,112 60,108 70,104" fill="#2de2ff" />
          <polygon className="hc-star hc-star-d" points="326,104 329,112 337,115 329,118 326,126 323,118 315,115 323,112" fill="#39ff7a" />
          <circle cx="318" cy="186" r="5" fill="#ff4fc3" />
          <circle cx="80" cy="176" r="4.5" fill="#ffb02e" />
        </>
      )}

      {isRadio && (
        <>
          <g className="hc-note-1" fill="#2de2ff">
            <rect x="64" y="88" width="6" height="30" rx="3" />
            <rect x="64" y="88" width="18" height="6" rx="3" />
            <circle cx="60" cy="118" r="7.5" />
          </g>
          <g className="hc-note-2" fill="#ff4fc3">
            <rect x="326" y="82" width="6" height="30" rx="3" />
            <rect x="326" y="82" width="18" height="6" rx="3" />
            <circle cx="322" cy="112" r="7.5" />
          </g>
          <g className="hc-note-1" fill="#39ff7a">
            <rect x="336" y="196" width="5" height="24" rx="2.5" />
            <rect x="336" y="196" width="14" height="5" rx="2.5" />
            <circle cx="333" cy="220" r="6" />
          </g>
          <rect className="hc-eq-1" x="58" y="206" width="6" height="18" rx="3" fill="#2de2ff" />
          <rect className="hc-eq-2" x="68" y="196" width="6" height="28" rx="3" fill="#39ff7a" />
          <rect className="hc-eq-3" x="78" y="202" width="6" height="22" rx="3" fill="#ff4fc3" />
        </>
      )}

      {isThink && (
        <>
          <polygon className="hc-star" points="78,86 82,98 94,102 82,106 78,118 74,106 62,102 74,98" fill="#ffb02e" />
          <polygon className="hc-star hc-star-d" points="324,114 327,123 336,126 327,129 324,138 321,129 312,126 321,123" fill="#2de2ff" />
          <circle cx="68" cy="164" r="5" fill="#39ff7a" />
        </>
      )}

      {isSoon && (
        <>
          <path className="hc-soon-arc-l" d="M 74 114 Q 60 144 74 174" fill="none" stroke="#ffb02e" strokeWidth="5" strokeLinecap="round" />
          <path className="hc-soon-arc-r" d="M 326 114 Q 340 144 326 174" fill="none" stroke="#ff4fc3" strokeWidth="5" strokeLinecap="round" />
          <polygon className="hc-star" points="86,74 89,82 97,85 89,88 86,96 83,88 75,85 83,82" fill="#39ff7a" />
          <polygon className="hc-star hc-star-d" points="314,74 317,82 325,85 317,88 314,96 311,88 303,85 311,82" fill="#2de2ff" />
        </>
      )}

      {isSleep && (
        <g fill="#2de2ff" fontFamily="system-ui, sans-serif" fontWeight="800">
          <text className="hc-zzz-1" x="284" y="108" fontSize="26">z</text>
          <text className="hc-zzz-2" x="308" y="82" fontSize="34" fill="#ff4fc3">Z</text>
        </g>
      )}

      {/* A teljes karakter csoportja (bólogatás / légzés / izgalom animációhoz) */}
      <g className="hc-rig">
        {/* Különálló farok réteg a test és a karok mögött */}
        <g className="hc-tail">
          <path
            d="M 244 316 C 284 316 312 292 314 252 C 315 234 303 222 291 228 C 282 233 282 250 284 264 C 286 282 272 294 244 296 Z"
            fill="#ffffff"
            stroke="#2a3348"
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <path
            d="M 291 228 C 303 222 315 234 314 252 C 304 250 293 245 284 238 C 284 233 287 230 291 228 Z"
            fill="#e4ecff"
            stroke="#2a3348"
            strokeWidth="3"
            strokeLinejoin="round"
          />
        </g>

        {/* Optimalizált animált karok (egyetlen <g> réteg karonként!) */}
        {isWave && (
          <g className="hc-wave-arm">
            <g transform="rotate(-32 146 244)">
              <use href={`#${id('raised-arm-l-shape')}`} fill="#2a3348" stroke="#2a3348" strokeWidth="8" strokeLinejoin="round" strokeLinecap="round" />
              <use href={`#${id('raised-arm-l-shape')}`} fill="#ffffff" />
              <ellipse cx="95" cy="245" rx="7" ry="6" fill="#ff6fa8" />
              <circle cx="83" cy="237" r="3" fill="#ff6fa8" />
              <circle cx="80" cy="245" r="3" fill="#ff6fa8" />
              <circle cx="85" cy="253" r="3" fill="#ff6fa8" />
              <polygon points="75,234 70,232 74,238" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
              <polygon points="71,243 66,245 71,247" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
              <polygon points="78,253 73,256 80,256" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
            </g>
          </g>
        )}

        {(isRadio || isSoon) && (
          <>
            <g className="hc-dj-arm-l">
              <g transform="rotate(-24 146 244)">
                <use href={`#${id('raised-arm-l-shape')}`} fill="#2a3348" stroke="#2a3348" strokeWidth="8" strokeLinejoin="round" strokeLinecap="round" />
                <use href={`#${id('raised-arm-l-shape')}`} fill="#ffffff" />
                <ellipse cx="95" cy="245" rx="7" ry="6" fill="#ff6fa8" />
                <circle cx="83" cy="237" r="3" fill="#ff6fa8" />
                <circle cx="80" cy="245" r="3" fill="#ff6fa8" />
                <circle cx="85" cy="253" r="3" fill="#ff6fa8" />
                <polygon points="75,234 70,232 74,238" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
                <polygon points="71,243 66,245 71,247" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
                <polygon points="78,253 73,256 80,256" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
              </g>
            </g>
            <g className="hc-dj-arm-r">
              <g transform="rotate(24 254 244)">
                <use href={`#${id('raised-arm-r-shape')}`} fill="#2a3348" stroke="#2a3348" strokeWidth="8" strokeLinejoin="round" strokeLinecap="round" />
                <use href={`#${id('raised-arm-r-shape')}`} fill="#ffffff" />
                <ellipse cx="303" cy="245" rx="7" ry="6" fill="#ff6fa8" />
                <circle cx="315" cy="237" r="3" fill="#ff6fa8" />
                <circle cx="318" cy="245" r="3" fill="#ff6fa8" />
                <circle cx="313" cy="253" r="3" fill="#ff6fa8" />
                <polygon points="323,234 328,232 324,238" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
                <polygon points="327,243 332,245 327,247" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
                <polygon points="320,253 325,256 318,256" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.5" strokeLinejoin="round" />
              </g>
            </g>
          </>
        )}

        {/* 1. réteg: Test + pihenő karok külső körvonala (CSAK sleep módban van bal pihenő kar!) */}
        <g fill="#2a3348" stroke="#2a3348" strokeWidth="8" strokeLinejoin="round" strokeLinecap="round">
          <use href={`#${id('core-body')}`} />
          {(isWave || isThink || isSleep) && <use href={`#${id('rest-arm-right')}`} />}
          {isSleep && <use href={`#${id('rest-arm-left')}`} />}
        </g>

        {/* 2. réteg: Tiszta fehér belső kitöltés (takarja a váll-illesztést) */}
        <g fill="#ffffff">
          <use href={`#${id('core-body')}`} />
          {(isWave || isThink || isSleep) && <use href={`#${id('rest-arm-right')}`} />}
          {isSleep && <use href={`#${id('rest-arm-left')}`} />}
        </g>

        {/* Lágy jégkék-levendula hasfolt */}
        <ellipse cx="200" cy="290" rx="34" ry="30" fill="#e4ecff" />

        {/* Alsó hátsó mancsok: ujjvonalak + 3-3 apró, finom karom */}
        <g stroke="#2a3348" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <line x1="162" y1="335" x2="162" y2="345" />
          <line x1="174" y1="335" x2="174" y2="345" />
          <polygon points="153,345 154,350 157,346" fill="#eef9ff" />
          <polygon points="166,348 168,353 170,348" fill="#eef9ff" />
          <polygon points="179,346 182,350 183,345" fill="#eef9ff" />

          <line x1="226" y1="335" x2="226" y2="345" />
          <line x1="238" y1="335" x2="238" y2="345" />
          <polygon points="217,345 218,350 221,346" fill="#eef9ff" />
          <polygon points="230,348 232,353 234,348" fill="#eef9ff" />
          <polygon points="243,346 246,350 247,345" fill="#eef9ff" />
        </g>

        {/* Pihenő karok ujjvonalai és apró karmai (fehér kézfej!) */}
        {(isWave || isThink || isSleep) && (
          <g stroke="#2a3348" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="250" y1="281" x2="250" y2="290" />
            <line x1="259" y1="280" x2="259" y2="289" />
            <polygon points="245,292 246,297 248,292" fill="#eef9ff" />
            <polygon points="254,293 255,298 257,293" fill="#eef9ff" />
            <polygon points="262,289 264,294 265,289" fill="#eef9ff" />
          </g>
        )}
        {isSleep && (
          <g stroke="#2a3348" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="150" y1="281" x2="150" y2="290" />
            <line x1="141" y1="280" x2="141" y2="289" />
            <polygon points="155,292 154,297 152,292" fill="#eef9ff" />
            <polygon points="146,293 145,298 143,293" fill="#eef9ff" />
            <polygon points="138,289 136,294 135,289" fill="#eef9ff" />
          </g>
        )}

        {/* Szivárványos nyakörv + arany akasztó + nagy valódi SuliBell logó medál */}
        <path d="M 148 218 Q 200 234 252 218" fill="none" stroke="#2a3348" strokeWidth="15" strokeLinecap="round" />
        <path d="M 150 218 Q 200 234 250 218" fill="none" stroke={`url(#${id('collarG')})`} strokeWidth="9" strokeLinecap="round" />
        <g className={isSoon ? 'hc-bell-shake' : 'hc-bell'}>
          <rect x="195" y="224" width="10" height="10" rx="4" fill="#ffb02e" stroke="#2a3348" strokeWidth="2" />
          <use href={`#${id('sb-logo')}`} x="200" y="259" />
        </g>

        {/* Fejhallgató pánt (KIZÁRÓLAG SuliRádió módban) */}
        {isRadio && (
          <>
            <path d="M 110 152 A 90 90 0 0 1 290 152" fill="none" stroke="#222a3d" strokeWidth="18" strokeLinecap="round" />
            <path d="M 114 148 A 86 86 0 0 1 286 148" fill="none" stroke="#2de2ff" strokeWidth="4.5" strokeLinecap="round" />
          </>
        )}

        {/* Fülek */}
        <path d="M 126 130 C 118 88 128 62 144 62 C 158 62 174 86 182 106 Z" fill="#ffffff" stroke="#2a3348" strokeWidth="4" strokeLinejoin="round" />
        <path d="M 134 118 C 130 91 135 76 144 76 C 153 76 164 90 169 104 Z" fill="#ff6fa8" />
        <path d="M 274 130 C 282 88 272 62 256 62 C 242 62 226 86 218 106 Z" fill="#ffffff" stroke="#2a3348" strokeWidth="4" strokeLinejoin="round" />
        <path d="M 266 118 C 270 91 265 76 256 76 C 247 76 236 90 231 104 Z" fill="#ff6fa8" />

        {/* Sima kerek cicafej */}
        <ellipse cx="200" cy="152" rx="80" ry="68" fill="#ffffff" stroke="#2a3348" strokeWidth="4" />

        {/* Fejhallgató fülpárnák (KIZÁRÓLAG SuliRádió módban) */}
        {isRadio && (
          <>
            <rect x="108" y="122" width="18" height="62" rx="9" fill="#222a3d" stroke="#12172b" strokeWidth="2.8" />
            <rect x="96" y="129" width="14" height="48" rx="6" fill="#2de2ff" />
            <rect x="88" y="137" width="10" height="32" rx="5" fill="#ff4fc3" />
            <rect x="91" y="147" width="4" height="12" rx="2" fill="#39ff7a" />

            <rect x="274" y="122" width="18" height="62" rx="9" fill="#222a3d" stroke="#12172b" strokeWidth="2.8" />
            <rect x="290" y="129" width="14" height="48" rx="6" fill="#2de2ff" />
            <rect x="302" y="137" width="10" height="32" rx="5" fill="#ff4fc3" />
            <rect x="305" y="147" width="4" height="12" rx="2" fill="#39ff7a" />
          </>
        )}

        {/* Szemek és arckifejezések */}
        {(isWave || isSoon) && (
          <g className="hc-eyes">
            <circle cx="163" cy="148" r="19" fill="#00e1ff" stroke="#2a3348" strokeWidth="2.8" />
            <circle cx="165" cy="149" r="10" fill="#12172b" />
            <circle cx="158" cy="141" r="4.8" fill="#ffffff" />
            <circle cx="170" cy="155" r="2.3" fill="#ffffff" />

            <circle cx="237" cy="148" r="19" fill="#39ff7a" stroke="#2a3348" strokeWidth="2.8" />
            <circle cx="235" cy="149" r="10" fill="#12172b" />
            <circle cx="230" cy="141" r="4.8" fill="#ffffff" />
            <circle cx="242" cy="155" r="2.3" fill="#ffffff" />
          </g>
        )}

        {(isRead || isWrite) && (
          <g>
            <circle cx="163" cy="148" r="18" fill="#00e1ff" stroke="#2a3348" strokeWidth="2.8" />
            <circle cx="237" cy="148" r="18" fill="#39ff7a" stroke="#2a3348" strokeWidth="2.8" />
            <g className={isRead ? 'hc-read-eyes' : ''}>
              <circle cx="163" cy={isWrite ? 154 : 151} r="9" fill="#12172b" />
              <circle cx="158" cy={isWrite ? 148 : 145} r="4" fill="#ffffff" />
              <circle cx="237" cy={isWrite ? 154 : 151} r="9" fill="#12172b" />
              <circle cx="232" cy={isWrite ? 148 : 145} r="4" fill="#ffffff" />
            </g>
          </g>
        )}

        {isRadio && (
          <>
            <path d="M 146 150 Q 163 130 180 150" fill="none" stroke="#12172b" strokeWidth="5.5" strokeLinecap="round" />
            <path d="M 220 150 Q 237 130 254 150" fill="none" stroke="#12172b" strokeWidth="5.5" strokeLinecap="round" />
          </>
        )}

        {isThink && (
          <>
            <circle cx="163" cy="148" r="19" fill="#00e1ff" stroke="#2a3348" strokeWidth="2.8" />
            <circle cx="164" cy="151" r="9" fill="#12172b" />
            <path d="M 143 148 A 20 20 0 0 1 183 148 Z" fill="#ffffff" stroke="#2a3348" strokeWidth="2.8" strokeLinejoin="round" />
            <circle cx="237" cy="148" r="19" fill="#39ff7a" stroke="#2a3348" strokeWidth="2.8" />
            <circle cx="236" cy="151" r="9" fill="#12172b" />
            <path d="M 217 148 A 20 20 0 0 1 257 148 Z" fill="#ffffff" stroke="#2a3348" strokeWidth="2.8" strokeLinejoin="round" />
          </>
        )}

        {isSleep && (
          <>
            <path d="M 146 152 Q 163 166 180 152" fill="none" stroke="#12172b" strokeWidth="5" strokeLinecap="round" />
            <path d="M 220 152 Q 237 166 254 152" fill="none" stroke="#12172b" strokeWidth="5" strokeLinecap="round" />
          </>
        )}

        {/* Pofapír */}
        <ellipse cx="138" cy="171" rx="11" ry="6" fill="#ff74ab" opacity={isThink ? 0.6 : 0.8} />
        <ellipse cx="262" cy="171" rx="11" ry="6" fill="#ff74ab" opacity={isThink ? 0.6 : 0.8} />

        {/* Bajuszok */}
        <g stroke="#2a3348" strokeWidth="3.2" strokeLinecap="round">
          <line x1="112" y1="158" x2="136" y2="162" />
          <line x1="108" y1="172" x2="134" y2="172" />
          <line x1="114" y1="186" x2="138" y2="180" />
          <line x1="288" y1="158" x2="264" y2="162" />
          <line x1="292" y1="172" x2="266" y2="172" />
          <line x1="286" y1="186" x2="262" y2="180" />
        </g>

        {/* Orr és száj */}
        <path
          d="M 192 167 Q 200 163 208 167 L 201.5 175 Q 200 177 198.5 175 Z"
          fill="#ff5a9c"
          stroke="#2a3348"
          strokeWidth="2.2"
          strokeLinejoin="round"
        />
        {(isWave || isRead || isWrite) && (
          <path d="M 184 181 Q 192 190 200 181 Q 208 190 216 181" fill="none" stroke="#2a3348" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
        )}
        {(isRadio || isSoon) && (
          <>
            <path d="M 181 180 Q 200 205 219 180 Z" fill="#2a3348" />
            <path d="M 190 190 Q 200 200 210 190 Z" fill="#ff5a9c" />
          </>
        )}
        {isThink && <line x1="189" y1="184" x2="211" y2="184" stroke="#2a3348" strokeWidth="3.6" strokeLinecap="round" />}
        {isSleep && <circle cx="200" cy="186" r="4.5" fill="#ff6fa8" stroke="#2a3348" strokeWidth="2.2" />}

        {/* === ÓRAI KELLÉKEK (KÖNYV/FÜZET KÜLSŐ BORÍTÓJA FELÉNK, ÍROTT BELSEJE A CICA FELÉ!) === */}
        {isRead && (
          <g className="hc-book">
            {/* Felül kilátszó fehér lapélek + magenta könyvjelző csúcsa */}
            <path d="M 122 264 Q 160 256 200 268 Q 240 256 278 264 L 278 274 Q 240 266 200 278 Q 160 266 122 274 Z" fill="#fffdf7" stroke="#2a3348" strokeWidth="3" strokeLinejoin="round" />
            <polygon points="244,254 256,255 256,267 250,263 244,267" fill="#ff4fc3" stroke="#2a3348" strokeWidth="2" strokeLinejoin="round" />

            {/* Nyitott tankönyv KÜLSŐ színes keményborítója */}
            <path d="M 116 268 Q 158 260 200 272 Q 242 260 284 268 L 284 336 Q 242 328 200 340 Q 158 328 116 336 Z" fill="#2de2ff" stroke="#2a3348" strokeWidth="3.8" strokeLinejoin="round" />
            {/* Középső könyvgerinc arany csíkokkal */}
            <rect x="193" y="271" width="14" height="69" rx="4" fill="#1c2338" stroke="#2a3348" strokeWidth="2.5" />
            <line x1="195" y1="284" x2="205" y2="284" stroke="#ffb02e" strokeWidth="3" strokeLinecap="round" />
            <line x1="195" y1="324" x2="205" y2="324" stroke="#ffb02e" strokeWidth="3" strokeLinecap="round" />

            {/* Külső borító díszítés (arany csillag + fehér címsávok) */}
            <polygon points="242,282 245,289 252,291 245,293 242,300 239,293 232,291 239,289" fill="#ffb02e" />
            <line x1="224" y1="308" x2="262" y2="305" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.9" />
            <line x1="230" y1="317" x2="256" y2="315" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" opacity="0.7" />
            <line x1="138" y1="296" x2="174" y2="299" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" opacity="0.65" />

            {/* Fehér külső mancsok két oldalról tartják a könyv borítóját + apró karmok */}
            <g fill="#ffffff" stroke="#2a3348" strokeWidth="3.5" strokeLinejoin="round">
              <rect x="104" y="284" width="24" height="28" rx="11" />
              <rect x="272" y="284" width="24" height="28" rx="11" />
            </g>
            <g stroke="#2a3348" strokeWidth="1.6" strokeLinecap="round">
              <line x1="118" y1="293" x2="126" y2="293" />
              <line x1="118" y1="301" x2="126" y2="301" />
              <line x1="274" y1="293" x2="282" y2="293" />
              <line x1="274" y1="301" x2="282" y2="301" />
              <polygon points="128,290 133,292 128,294" fill="#eef9ff" />
              <polygon points="128,299 133,301 128,303" fill="#eef9ff" />
              <polygon points="272,290 267,292 272,294" fill="#eef9ff" />
              <polygon points="272,299 267,301 272,303" fill="#eef9ff" />
            </g>
          </g>
        )}

        {isWrite && (
          <g>
            {/* Jobb mancs + ceruza a füzet borítója MÖGÖTT: a ceruza hegye a cica felőli belső lapokra ír! */}
            <g className="hc-write-hand">
              <g transform="rotate(-24 236 270)">
                <rect x="228" y="218" width="14" height="46" rx="4" fill="#ffb02e" stroke="#2a3348" strokeWidth="2.8" />
                <rect x="228" y="210" width="14" height="10" rx="3" fill="#ff6fa8" stroke="#2a3348" strokeWidth="2.5" />
                <polygon points="228,264 242,264 235,278" fill="#ffe0b2" stroke="#2a3348" strokeWidth="2.5" strokeLinejoin="round" />
                <polygon points="233,273 237,273 235,278" fill="#2a3348" />
              </g>
              <circle cx="252" cy="258" r="14" fill="#ffffff" stroke="#2a3348" strokeWidth="3.5" />
              <line x1="244" y1="255" x2="253" y2="253" stroke="#2a3348" strokeWidth="1.6" strokeLinecap="round" />
              <line x1="246" y1="262" x2="255" y2="260" stroke="#2a3348" strokeWidth="1.6" strokeLinecap="round" />
            </g>

            {/* Felül kilátszó fehér lapélek (a cica felé eső írott oldalak széle) */}
            <rect x="136" y="264" width="128" height="10" rx="4" fill="#fffdf7" stroke="#2a3348" strokeWidth="3" />

            {/* Iskolai füzet KÜLSŐ lila borítója felénk */}
            <rect x="132" y="270" width="136" height="74" rx="10" fill="#7c5cff" stroke="#2a3348" strokeWidth="3.8" />
            {/* Színes bal oldali gerinccsík + spirálkötés */}
            <rect x="134" y="272" width="16" height="70" rx="5" fill="#2de2ff" />
            <g stroke="#2a3348" strokeWidth="3.2" strokeLinecap="round">
              <line x1="126" y1="282" x2="138" y2="282" />
              <line x1="126" y1="298" x2="138" y2="298" />
              <line x1="126" y1="314" x2="138" y2="314" />
              <line x1="126" y1="330" x2="138" y2="330" />
            </g>
            {/* Klasszikus fehér füzetcímke középen */}
            <rect x="170" y="286" width="76" height="40" rx="6" fill="#fffdf7" stroke="#2a3348" strokeWidth="2.5" />
            <line x1="182" y1="300" x2="234" y2="300" stroke="#2a3348" strokeWidth="3" strokeLinecap="round" />
            <line x1="188" y1="313" x2="228" y2="313" stroke="#9fb1d1" strokeWidth="2.6" strokeLinecap="round" />

            {/* Bal fehér mancs tartja a füzetet oldalról */}
            <rect x="116" y="294" width="24" height="28" rx="11" fill="#ffffff" stroke="#2a3348" strokeWidth="3.5" />
            <line x1="130" y1="303" x2="138" y2="303" stroke="#2a3348" strokeWidth="1.6" strokeLinecap="round" />
            <line x1="130" y1="311" x2="138" y2="311" stroke="#2a3348" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        )}

        {/* Gondolkodó mancs az állnál (külső kézfej fehér + apró karmok) */}
        {isThink && (
          <g className="hc-think-paw">
            <g transform="rotate(24 152 244)">
              <g fill="#2a3348" stroke="#2a3348" strokeWidth="7" strokeLinejoin="round">
                <rect x="144" y="204" width="22" height="46" rx="11" />
                <circle cx="155" cy="206" r="13" />
                <circle cx="146" cy="194" r="6" />
                <circle cx="155" cy="191" r="6" />
                <circle cx="164" cy="194" r="6" />
              </g>
              <g fill="#ffffff">
                <rect x="144" y="204" width="22" height="46" rx="11" />
                <circle cx="155" cy="206" r="13" />
                <circle cx="146" cy="194" r="6" />
                <circle cx="155" cy="191" r="6" />
                <circle cx="164" cy="194" r="6" />
              </g>
              <line x1="151" y1="198" x2="151" y2="190" stroke="#2a3348" strokeWidth="1.6" strokeLinecap="round" />
              <line x1="159" y1="198" x2="159" y2="190" stroke="#2a3348" strokeWidth="1.6" strokeLinecap="round" />
              <polygon points="144,189 143,184 148,188" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.4" strokeLinejoin="round" />
              <polygon points="153,186 155,181 157,186" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.4" strokeLinejoin="round" />
              <polygon points="162,188 166,184 166,189" fill="#eef9ff" stroke="#2a3348" strokeWidth="1.4" strokeLinejoin="round" />
            </g>
          </g>
        )}
      </g>
    </svg>
  )
})

export default HexCica
