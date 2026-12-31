/**
 * Tiszta (DOM-mentes) Játéktár katalógus és útvonal-segédfüggvények.
 * Node tesztekből (`npm run check`) és böngészőből egyaránt futtatható.
 *
 * Mobilos játékok tervezési irányelvei:
 * - Érinthető elemek: min. 44×44 px (Androidon ajánlott 48 dp), min. 8 px térközzel,
 *   a fő vezérlők a képernyő alsó harmadában, hüvelykujj-közelben.
 * - Gesztusvédelem: `overscroll-behavior: none` és `touch-action` a lehúzásos frissítés
 *   és az oldalsó visszalépés-gesztus ellen, rendszer-gesztuszónák elkerülésével.
 * - Magasság: `100dvh` a dinamikusan változó böngészősávok követéséhez.
 * - Mentés: hosszabb haladásnál a `localStorage` mellett `accountSync` fiók-szinkronizáció bekötése.
 */

export type GamePlatform = 'pc' | 'mobile'
export type GameStatus = 'live' | 'beta' | 'coming_soon'
export type GameFilter = 'all' | 'playable' | 'pc' | 'mobile' | 'coming_soon'
export type GameArtPattern = 'tactical' | 'tycoon' | 'stealth' | 'cards' | 'puzzle' | 'stairs' | 'toss'

export interface GameControlHint {
  keys: string
  action: string
}

export interface GameScreenshot {
  src: string
  caption: string
}

export interface GameCatalogItem {
  slug: string
  title: string
  tagline: string
  description: string
  platform: GamePlatform
  status: GameStatus
  genre: string
  featured?: boolean
  accent: string
  accentSecondary: string
  icon: string
  artPattern: GameArtPattern
  coverUrl?: string
  screenshots?: GameScreenshot[]
  logoUrl?: string
  playUrl?: string
  controls?: GameControlHint[]
  features: string[]
  playersLabel: string
  estSession: string
  baseHype: number
}

export interface TestGameCatalogItem extends GameCatalogItem {
  versionLabel: string
  testNotes: string[]
}

export const GAME_CATALOG: readonly GameCatalogItem[] = [
  {
    slug: 'suli-front',
    title: 'Suli-Front',
    tagline: 'Tervezz tanórán, indulj rohamra kicsengetéskor, és foglald el a háromszintes iskolaépület termeit!',
    description:
      'A SuliBell böngészőben futó taktikai-stratégiai játéka az iskola háromszintes térképén. Tanórán gyűjts energiát, fejlessz és állítsd össze a csapataidat, a szünetben pedig irányítsd az egységeket a folyosókon és lépcsőkön át!\n\nA szabad játék többféle játékmódja, az oktatómód, a kampány és a heti kihívás mellett saját háromszintes pályaszerkesztővel és helyi pályatárral is vár.',
    platform: 'pc',
    status: 'live',
    genre: 'Valós idejű stratégia',
    featured: true,
    accent: '#2de2ff',
    accentSecondary: '#ff4fc3',
    icon: '🛡️',
    artPattern: 'tactical',
    coverUrl: '/suli-front-preview.png',
    logoUrl: '/games/suli-front/suli-front.svg',
    playUrl: '/games/suli-front/index.html',
    controls: [
      { keys: 'Bal klikk / Keret', action: 'Csapatok és termek kijelölése' },
      { keys: 'Jobb klikk', action: 'Útvonal és teremfoglalás' },
      { keys: 'W A S D + Görgő', action: 'Térkép mozgatása és nagyítás' },
      { keys: 'Q / E (F1–F3)', action: 'Váltás az emeletek között' },
      { keys: 'T', action: 'Fejlesztési fa megnyitása' },
      { keys: 'Space / P', action: 'Megállítás és menü' },
    ],
    features: [
      'Háromszintes iskolaépület, tanóra–szünet ritmusú összecsapások',
      'Oktatómód, kampány, többféle játékmód és heti kihívás',
      'Beépített pályaszerkesztő, saját pályatár és feloldható emblémák',
    ],
    playersLabel: '1 játékos',
    estSession: '10–20 perc',
    baseHype: 0,
  },
  {
    slug: 'bufe-tycoon',
    title: 'Büfé Tycoon',
    tagline:
      'Vedd át a 2. emeleti büfé és az előtte lévő ülőhelyes folyosó irányítását, állíts fel pultokat és automatákat, és éld túl a szünetekben rázúduló diáktömeget!',
    description:
      'Iskolai büfé- és logisztika-szimulátor izometrikus nézetben, az iskola 2. emeletén! Tanóra alatt rendezd be a kiadópultot, a konyhát és az ülőhelyes folyosót, rendelj készterméket vagy friss alapanyagokat, állítsd be az árakat és az akciókat, vagy vegyél fel napi személyzetet.\n\nA nap hat tanórából, öt szünetből és hazamenetelből áll: figyeld a minitérképen a várható forgalmat, tartsd kézben a sorokat és a tisztaságot, hogy magas maradjon az elégedettség! A játék folyamatosan ment a gépedre, és bármikor megállíthatod.',
    platform: 'pc',
    status: 'beta',
    genre: '2D menedzsment, tycoon',
    accent: '#ffb02e',
    accentSecondary: '#39ff7a',
    icon: '🥐',
    artPattern: 'tycoon',
    coverUrl: '/bufe-tycoon-preview.png',
    logoUrl: '/games/bufe-tycoon/bufe-tycoon.svg',
    playUrl: '/games/bufe-tycoon/index.html',
    controls: [
      { keys: '1 / 2 / 3', action: 'Pult, automata és ülőhely építése' },
      { keys: '4 / 5', action: 'Kijelölés és bontás (teljes visszatérítéssel)' },
      { keys: 'R + Bal / Jobb klikk', action: 'Forgatás, lerakás és gyors bontás' },
      { keys: 'W A S D + Görgő', action: 'Térkép mozgatása és nagyítás' },
      { keys: 'Space', action: 'Szünet indítása és sebességváltás (1× / 2×)' },
      { keys: 'P / Esc', action: 'Azonnali megállítás és mentés' },
    ],
    features: [
      'Izometrikus 2. emeleti büfé, kiadóablak, konyha, raktár és ülőhelyes folyosó',
      'Teljes tanítási nap hat órával, akciókkal, friss készítéssel és személyzettel',
      'Minitérkép, napi statisztika, folyamatos helyi mentés és azonnali szüneteltetés',
    ],
    playersLabel: '1 játékos',
    estSession: '5–15 perc (menthető)',
    baseHype: 0,
  },
  {
    slug: 'csendes-folyoso',
    title: 'Csendes Folyosó',
    tagline:
      'Sötétedő folyosók, járőröző tanárok, zseblámpa és feszült lopakodás. Maradj csendben, keress fedezéket, és juss ki a becsöngetés előtt!',
    description:
      'Egy felülnézetes, valós idejű lopakodós játék, ahol minden pálya egy különálló emeletet vagy folyosószakaszt jelent. A látókúpok, a fények és a hangterjedés miatt minden lépés számít: fuss túl gyorsan, és máris rád figyelnek; rejtőzz el szekrények mögé, vagy dobj el egy papírrepülőt és radírt, hogy eltereld a járőröző tanárok és portások figyelmét.\n\nA cél, hogy megtaláld a szükséges kulcsokat, és észrevétlenül kijuss, mielőtt lejár az idő. A napi közös pályán mindenki ugyanazzal az elrendezéssel indul, így valódi verseny alakul ki a leggyorsabb és legcsendesebb kijutásért a ranglistán. Kifejezetten billentyűzetre és egérre készült (WASD mozgás, Shift lopakodás, egérrel célzott zseblámpa, Space dobás, E interakció), azonnali szüneteltetéssel.',
    platform: 'pc',
    status: 'coming_soon',
    genre: '2D lopakodós roguelite',
    accent: '#8a5cff',
    accentSecondary: '#ffb02e',
    icon: '🔦',
    artPattern: 'stealth',
    controls: [
      { keys: 'W A S D', action: 'Mozgás a folyosókon' },
      { keys: 'Shift', action: 'Csendes lopakodás' },
      { keys: 'Egér', action: 'Zseblámpa célzása és körülnézés' },
      { keys: 'Space', action: 'Elterelés dobása (papírrepülő, radír)' },
      { keys: 'E', action: 'Interakció, kulcsok és fedezék' },
      { keys: 'Esc / P', action: 'Azonnali szüneteltetés' },
    ],
    features: [
      'Valós idejű látókúpok, fények és lépéshang-terjedés',
      'Elterelő eszközök (papírrepülő, radír) és szekrényes rejtekhelyek',
      'Napi közös pálya és ranglista a leggyorsabb, legcsendesebb kijutásért',
    ],
    playersLabel: '1 játékos (Egér + billentyűzet)',
    estSession: '5–15 perc',
    baseHype: 0,
  },
  {
    slug: 'pad-dontes',
    title: 'Pad-Döntés',
    tagline:
      'Húzd balra vagy jobbra a kártyákat sulis szituációknál, és tartsd egyensúlyban a jegyeidet, az energiádat, a népszerűségedet meg a tanári bizalmat!',
    description:
      'Egy gyors, humoros, lapozós túlélőjáték szünetekre és buszozásra, amelyet egyetlen hüvelykujjal irányítasz. Minden körben új iskolai dilemma jön szembe: puskázás dolgozatnál, utolsó percben elfogyó büfékészlet, váratlan felelés, osztálykirándulás vagy egy gyanúsan halk lyukasóra. Balra vagy jobbra húzva döntesz, és minden választás elmozdítja a négy mutatót.\n\nA cél, hogy minél tovább bent maradj úgy, hogy egyik érték se üssön ki nullára vagy százra. Nincs időnyomás, és minden döntés után automatikusan ment, így gond nélkül félreteheted, ha közben megjön a busz vagy becsöngetnek.',
    platform: 'mobile',
    status: 'coming_soon',
    genre: 'Egyujjas döntéshozó kártyajáték',
    accent: '#ff4fc3',
    accentSecondary: '#2de2ff',
    icon: '🃏',
    artPattern: 'cards',
    features: [
      'Álló nézet és egyujjas balra–jobbra kártyahúzás',
      'Négy egyensúlyban tartandó mutató és humoros sulis dilemmák',
      'Időnyomás nélküli játékmenet automatikus mentéssel minden döntés után',
    ],
    playersLabel: '1 játékos (Álló nézet, egykezes érintés)',
    estSession: 'Bármikor félretehető',
    baseHype: 0,
  },
  {
    slug: 'taskapakolas',
    title: 'Táskapakolás',
    tagline:
      'Rendezd be a 8x8-as iskolatáskádat könyvekkel, füzetekkel és uzsonnával egyetlen ujjal — ha megtelik egy sor vagy oszlop, felszabadul a hely!',
    description:
      'Nyugodt tempójú mobilos kirakós játék, ahol semmi nem mozog, amíg nem lépsz. Különböző alakú iskolai tárgyak érkeznek (tankönyvek, tolltartó, tornazsák, kulacs, uzsonnásdoboz), neked pedig egy 8x8-as rácsra kell őket behúznod úgy, hogy ne fogyjon el a hely. Amint kitöltesz egy teljes sort vagy oszlopot, eltűnik és kombópontot ad.\n\nA napi közös tárgy-sorozatnál mindenki ugyanazzal a kihívással indul a ranglistáért, a folyamatos mentés miatt pedig két szünet között is folytathatod onnan, ahol abbahagytad.',
    platform: 'mobile',
    status: 'coming_soon',
    genre: 'Egyujjas logikai kirakós',
    accent: '#39ff7a',
    accentSecondary: '#2de2ff',
    icon: '🎒',
    artPattern: 'puzzle',
    features: [
      '8×8-as táskarács könyvekkel, tolltartóval, kulaccsal és uzsonnával',
      'Nyugodt, lépésalapú tempó folyamatos mentéssel két szünet között is',
      'Napi közös tárgy-sorozat és kombóalapú ranglista',
    ],
    playersLabel: '1 játékos (Álló nézet, egykezes érintés)',
    estSession: 'Folyamatosan menthető',
    baseHype: 0,
  },
  {
    slug: 'lepcsorohanas',
    title: 'Lépcsőrohanás',
    tagline:
      'Érj fel a 2. emeletre becsöngetésig! Koppints az előrelépéshez, húzz oldalra a kikerüléshez, és kerüld el a csúszós folyosókat meg az elhagyott táskákat!',
    description:
      'Pörgős, 1–3 perces menetekre szabott függőleges ügyességi játék, amelyben álló nézetben, egy kézzel kell átjutnod a sulis csúcsforgalmon. Koppintással ugrasz egy sorral feljebb, oldalra húzással pedig kitérsz a felmosókocsik, lelassuló csoportok, guruló labdák és pocsolyák elől.\n\nSokáig nem állhatsz egy helyben, mert szorít a becsöngetés. A végtelen módban minden megtett szint után gyorsul a tempó, így kifejezetten jó a napi rekordok kergetésére.',
    platform: 'mobile',
    status: 'coming_soon',
    genre: 'Egyujjas ügyességi arcade',
    accent: '#ffb02e',
    accentSecondary: '#ff4fc3',
    icon: '🏃',
    artPattern: 'stairs',
    features: [
      'Álló nézetes, egykezes koppintás és oldalra kitérés',
      'Sulis akadályok: felmosókocsik, táskák, pocsolyák és tömeg',
      '1–3 perces gyorsuló menetek és végtelen mód napi rekordokhoz',
    ],
    playersLabel: '1 játékos (Álló nézet, egykezes érintés)',
    estSession: '1–3 perc',
    baseHype: 0,
  },
  {
    slug: 'papirkosar',
    title: 'Papírkosár',
    tagline:
      'Húzd hátra, célozz, és pökkentsd be a gyűrt papírgolyót a kukába — egy kézzel, akár offline is!',
    description:
      'Egyetlen húzó mozdulatra épülő, egykezes tantermi dobálós játék a SuliBell Android appban. Offline is gond nélkül játszható, és a folyamatban lévő menet automatikusan mentődik.\n\nHárom játékmód vár: a Széria, a 60 másodperces Időfutam és a naponta változó Napi szél — fokozatosan nehezedő kihívásokkal és saját, közös toplistával.',
    platform: 'mobile',
    status: 'live',
    genre: 'Egyujjas fizikai ügyességi',
    accent: '#2de2ff',
    accentSecondary: '#8a5cff',
    icon: '🗑️',
    artPattern: 'toss',
    coverUrl: '/games/papirkosar/cover.png',
    screenshots: [
      { src: '/games/papirkosar/menu.png', caption: 'Főmenü és az utoljára játszott mód' },
      { src: '/games/papirkosar/gameplay.png', caption: 'Egykezes célzás és dobás a tanteremben' },
      { src: '/games/papirkosar/modes.png', caption: 'Széria, Időfutam és Napi szél játékmódok' },
    ],
    features: [
      'Egyujjas húzó-célzó irányítás és offline is működő játékmenet',
      'Három játékmód: Széria, Időfutam és Napi szél',
      'Fokozatos nehezítés és közös Papírkosár-toplista',
    ],
    playersLabel: '1 játékos (Álló nézet, egykezes érintés)',
    estSession: '1–4 perc',
    baseHype: 0,
  },
]

export const TEST_GAME_CATALOG: readonly TestGameCatalogItem[] = [
  {
    slug: 'bufe-tycoon',
    title: 'Büfé Tycoon',
    versionLabel: 'Tesztelői kiadás',
    tagline:
      'Új animált főmenü, három iskola pályacélokkal, konyhás, minijátékok és kibővített személyzet!',
    description:
      'A Büfé Tycoon legfrissebb tesztelői kiadása új, animált főmenüvel, iskolaválasztással és pályánkénti célokkal (Klasszikus 2. emelet, Liget Gimnázium, Duna Technikum).\n\nPróbáld ki a konyhás szerepkört és a friss rendeléseket, a minijátékokat és az XP-fejlesztéseket, valamint a tartósan felvehető személyzetet. Ha hibát vagy furcsaságot találsz, jelezd!',
    platform: 'pc',
    status: 'beta',
    genre: '2D menedzsment, tycoon',
    accent: '#ffb02e',
    accentSecondary: '#39ff7a',
    icon: '🥐',
    artPattern: 'tycoon',
    coverUrl: '/games/bufe-tycoon-test/preview.png',
    logoUrl: '/games/bufe-tycoon/bufe-tycoon.svg',
    playUrl: '/games/bufe-tycoon-test/index.html',
    controls: [
      { keys: '1 / 2 / 3', action: 'Pult, automata és ülőhely építése' },
      { keys: '4 / 5', action: 'Kijelölés és bontás (teljes visszatérítéssel)' },
      { keys: 'R + Bal / Jobb klikk', action: 'Forgatás, lerakás és gyors bontás' },
      { keys: 'W A S D + Görgő', action: 'Térkép mozgatása és nagyítás' },
      { keys: 'Space', action: 'Szünet indítása és sebességváltás (1× / 2×)' },
      { keys: 'P / Esc', action: 'Azonnali megállítás és mentés' },
    ],
    features: [
      'Új animált főmenü, iskolaválasztás és pályánkénti fejlődés/célok',
      'Konyhás dolgozó, friss készítés (csiga, szendvics, melegszendvics, kávé) és jegestea',
      'Minijátékok napi XP-jutalommal, képességfejlesztések és tartós személyzet',
    ],
    testNotes: [
      'Új animált főmenü, iskolaválasztás és pályánkénti fejlődés/célok',
      'Konyhás dolgozó, friss készítés (csiga, szendvics, melegszendvics, kávé) és jegestea',
      'Minijátékok napi XP-jutalommal, képességfejlesztések és tartós személyzet',
    ],
    playersLabel: '1 játékos',
    estSession: '5–15 perc (menthető)',
    baseHype: 0,
  },
]

const GAME_STORE_PREFIXES = ['/jatektar', '/játéktár', '/jatekok', '/játékok'] as const
const GAME_STORE_TEST_SEGMENTS = ['teszteles', 'tesztelés', 'teszt'] as const

/**
 * Normalizálja a Játéktár útvonalakat (`/jatekok`, `/játéktár`, `/játékok`, `/jatektar/<slug>`
 * és a `/jatektar/teszteles[/<slug>]` tesztelői útvonalakat).
 * Ha nem Játéktár útvonalról van szó (pl. `/jatek` Mini-Aréna), `null`-t ad vissza.
 */
export function normalizeGameStorePath(pathname: string): string | null {
  let decoded = pathname
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    /* hibás URL-kódolás esetén marad az eredeti */
  }
  const lower = decoded.toLowerCase()
  for (const prefix of GAME_STORE_PREFIXES) {
    if (lower === prefix || lower === `${prefix}/`) {
      return '/jatektar'
    }
    if (lower.startsWith(`${prefix}/`)) {
      const rest = lower.slice(prefix.length + 1).replace(/\/+$/, '')
      if (!rest) return '/jatektar'
      const parts = rest.split('/').filter(Boolean)
      if (parts.length > 0 && (GAME_STORE_TEST_SEGMENTS as readonly string[]).includes(parts[0])) {
        const tail = parts.slice(1).join('/')
        return tail ? `/jatektar/teszteles/${tail}` : '/jatektar/teszteles'
      }
      return `/jatektar/${rest}`
    }
  }
  return null
}

/** Igaz, ha az útvonal a Játéktár privát tesztelői oldalára mutat (`/jatektar/teszteles`). */
export function isGameStoreTestPath(pathname: string): boolean {
  const norm = normalizeGameStorePath(pathname)
  return norm === '/jatektar/teszteles' || Boolean(norm?.startsWith('/jatektar/teszteles/'))
}

/** Kinyeri a tesztjáték slug-ját a `/jatektar/teszteles/<slug>` útvonalból, vagy `null`-t ad. */
export function parseGameStoreTestSlug(pathname: string): string | null {
  const norm = normalizeGameStorePath(pathname)
  if (!norm || !norm.startsWith('/jatektar/teszteles/')) return null
  const slug = norm.slice('/jatektar/teszteles/'.length).split('/')[0]?.trim()
  return slug || null
}

/** Kinyeri a játék slug-ját a `/jatektar/<slug>` útvonalból, vagy `null`-t ad a fő listán és tesztoldalon. */
export function parseGameStoreSlug(pathname: string): string | null {
  if (isGameStoreTestPath(pathname)) return null
  const norm = normalizeGameStorePath(pathname)
  if (!norm || norm === '/jatektar') return null
  const slug = norm.slice('/jatektar/'.length).split('/')[0]?.trim()
  return slug || null
}

export function findTestGameBySlug(
  slug: string | null | undefined,
  items: readonly TestGameCatalogItem[] = TEST_GAME_CATALOG,
): TestGameCatalogItem | undefined {
  if (!slug) return undefined
  const needle = slug.trim().toLowerCase()
  return items.find(item => item.slug.toLowerCase() === needle)
}

export function findGameBySlug(
  slug: string | null | undefined,
  items: readonly GameCatalogItem[] = GAME_CATALOG,
): GameCatalogItem | undefined {
  if (!slug) return undefined
  const raw = slug.trim().toLowerCase()
  const needle = raw === 'papirkosar-pro' ? 'papirkosar' : raw
  return items.find(item => item.slug.toLowerCase() === needle)
}

export function getFeaturedGame(items: readonly GameCatalogItem[] = GAME_CATALOG): GameCatalogItem {
  return items.find(item => item.featured) ?? items[0]
}

export function filterGameCatalog(
  items: readonly GameCatalogItem[],
  filter: GameFilter,
  query = '',
): GameCatalogItem[] {
  const q = query.trim().toLowerCase()
  return items.filter(item => {
    if (filter === 'playable' && item.status === 'coming_soon') return false
    if (filter === 'pc' && item.platform !== 'pc') return false
    if (filter === 'mobile' && item.platform !== 'mobile') return false
    if (filter === 'coming_soon' && item.status !== 'coming_soon') return false
    if (!q) return true
    const haystack = `${item.title} ${item.genre} ${item.tagline} ${item.platform === 'pc' ? 'pc számítógép' : 'mobil app'}`.toLowerCase()
    return haystack.includes(q)
  })
}
