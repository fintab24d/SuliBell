import { useEffect, useState, type MouseEvent } from 'react'
import { APP_NAME, DEFAULT_LOGO_URL } from './lib/brand'
import { SCHOOL_SLUG, supabase } from './lib/supabase'
import { trackPageVisit } from './lib/visits'

export type LegalDocId = 'aszf' | 'adatvedelem' | 'impresszum'

/**
 * Üzemeltetői és szolgáltatói adatok.
 * Ha a kapcsolati e-mail címet frissíteni szeretnéd, elég csak itt átírni.
 */
const LEGAL_INFO = {
  serviceName: APP_NAME,
  domain: 'https://sulibell.com',
  operatorName: 'Finta Benjámin',
  operatorType: 'magánszemély',
  contactEmail: 'kapcsolat@sulibell.com',
  hostingName: 'Vercel Inc.',
  hostingAddress: '440 N Barranca Ave #4133, Covina, CA 91723, Amerikai Egyesült Államok',
  hostingUrl: 'https://vercel.com',
  dbAuthProvider: 'Supabase Inc.',
  dbAuthUrl: 'https://supabase.com',
  supportProviders: 'Ko-fi / Stripe',
  lastUpdated: '2026. december 24.',
} as const

const DOC_META: Record<LegalDocId, { path: string; label: string; title: string }> = {
  aszf: {
    path: '/aszf',
    label: 'ÁSZF',
    title: `ÁSZF – ${APP_NAME}`,
  },
  adatvedelem: {
    path: '/adatvedelem',
    label: 'Adatkezelés',
    title: `Adatkezelési tájékoztató – ${APP_NAME}`,
  },
  impresszum: {
    path: '/impresszum',
    label: 'Impresszum',
    title: `Impresszum – ${APP_NAME}`,
  },
}

function docFromPath(pathname: string): LegalDocId {
  const clean = decodeURIComponent(pathname).toLowerCase()
  if (clean.startsWith('/adatvedelem') || clean.startsWith('/adatvédelem')) return 'adatvedelem'
  if (clean.startsWith('/impresszum')) return 'impresszum'
  return 'aszf'
}

function ContactEmailBadge() {
  const isPlaceholder = LEGAL_INFO.contactEmail.includes('[')
  if (isPlaceholder) {
    return <code className="legal-placeholder">{LEGAL_INFO.contactEmail}</code>
  }
  return <a href={`mailto:${LEGAL_INFO.contactEmail}`}>{LEGAL_INFO.contactEmail}</a>
}

/** Jogi oldalak (/aszf, /adatvedelem, /impresszum) egységes, SuliBell stílusú nézetben. */
export default function LegalPage({ initialDoc }: { initialDoc: LegalDocId }) {
  const [doc, setDoc] = useState<LegalDocId>(initialDoc)

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'dark'
    document.documentElement.dataset.style = localStorage.getItem('style') ?? 'neon'
  }, [])

  useEffect(() => {
    document.title = DOC_META[doc].title
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [doc])

  useEffect(() => {
    const onPop = () => setDoc(docFromPath(location.pathname))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (!supabase) return
    void (async () => {
      try {
        const { data } = await supabase
          .from('schools')
          .select('id')
          .eq('slug', SCHOOL_SLUG)
          .maybeSingle()
        if (data?.id) void trackPageVisit(data.id, DOC_META[doc].path)
      } catch {
        /* ignore */
      }
    })()
  }, [doc])

  const switchDoc = (e: MouseEvent<HTMLAnchorElement>, next: LegalDocId) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    if (next === doc) return
    try {
      window.history.pushState(null, '', DOC_META[next].path)
    } catch {
      /* ignore */
    }
    setDoc(next)
  }

  return (
    <main className="legal-page">
      <header className="extras-hdr">
        <a className="brand" href="/" style={{ textDecoration: 'none', color: 'inherit' }}>
          <img src={DEFAULT_LOGO_URL} alt="" className="brand-logo" />
          <span>{APP_NAME}</span>
        </a>
        <a className="btn" href="/">← Vissza a főoldalra</a>
      </header>

      <nav className="legal-tabs" aria-label="Jogi dokumentumok">
        {(['aszf', 'adatvedelem', 'impresszum'] as const).map(id => (
          <a
            key={id}
            href={DOC_META[id].path}
            className={`legal-tab ${doc === id ? 'active' : ''}`}
            aria-current={doc === id ? 'page' : undefined}
            onClick={e => switchDoc(e, id)}
          >
            {DOC_META[id].label}
          </a>
        ))}
      </nav>

      <article className="panel legal-card">
        {doc === 'aszf' && (
          <>
            <div className="legal-head">
              <span className="extras-badge">Általános Szerződési Feltételek</span>
              <h1>Felhasználási feltételek (ÁSZF)</h1>
              <p className="legal-updated">Utolsó frissítés: {LEGAL_INFO.lastUpdated}</p>
            </div>

            <div className="legal-callout warn">
              <strong>Fontos tudnivaló a csengetésről és a visszaszámlálóról</strong>
              <p>
                A SuliBell csengetési rendje, az órák és szünetek visszaszámlálója kizárólag{' '}
                <b>tájékoztató jellegű</b>. Technikai hiba, internetkimaradás, szerver- vagy óraeltérés,
                elírás, illetve váratlan iskolai napirend-változás esetén az üzemeltető nem vállal
                felelősséget az ebből eredő késésért vagy tévedésért. Mindig az iskola saját, hivatalos
                csengetése és az oktatási intézmény tájékoztatása az irányadó.
              </p>
            </div>

            <section className="legal-section">
              <h2>1. A szolgáltatás és az üzemeltető</h2>
              <p>
                A <b>SuliBell</b> ({LEGAL_INFO.domain}) egy diákoknak készült online iskolai csengetési
                rend és visszaszámláló alkalmazás, amely személyre szabható saját órarenddel,
                felhasználói fiókkal (Játékosprofillal), szüneti mini-játékokkal, ranglistával,
                szavazással és szüneti zenegéppel működik.
              </p>
              <p>
                Az oldalt <b>{LEGAL_INFO.operatorName}</b> ({LEGAL_INFO.operatorType}) üzemelteti. A
                weboldal használatával elfogadod a jelen feltételeket.
              </p>
            </section>

            <section className="legal-section">
              <h2>2. Felhasználói fiók és közösségi szabályok</h2>
              <p>
                A SuliBell alapfunkciói regisztráció nélkül is elérhetők. Ha felhasználói fiókot
                (Játékosprofilt) hozol létre az eredményeid, beállításaid vagy órarended szinkronizálásához,
                az alábbi szabályok vonatkoznak rád:
              </p>
              <ul>
                <li>
                  <b>Normális névhasználat:</b> tilos sértő, trágár, gyűlöletkeltő, zaklató, másokat
                  lejárató vagy megtévesztő felhasználónevet választani.
                </li>
                <li>
                  <b>Tisztességes használat:</b> tilos a ranglistákat, szavazásokat vagy zenekéréseket
                  automatizált eszközökkel, hibák kihasználásával vagy spameléssel befolyásolni.
                </li>
                <li>
                  <b>Moderáció:</b> a szabályokat sértő felhasználónevet, beküldött tartalmat, elért
                  eredményt vagy fiókot az üzemeltető előzetes értesítés nélkül módosíthatja,
                  eltávolíthatja vagy törölheti.
                </li>
                <li>
                  <b>Belépési adatok:</b> a fiókodhoz tartozó PIN-kód és munkamenet biztonságos
                  megőrzése a te felelősséged.
                </li>
              </ul>
            </section>

            <section className="legal-section">
              <h2>3. Önkéntes támogatások és támogatói juttatások</h2>
              <p>
                A SuliBell működését önkéntes támogatásokkal lehet segíteni a{' '}
                <b>{LEGAL_INFO.supportProviders}</b> rendszerén keresztül. A támogatás nem feltétele az
                oldal alapvető használatának.
              </p>
              <ul>
                <li>
                  <b>Fizetésfeldolgozás:</b> a pénzügyi tranzakciót teljes egészében a Ko-fi és a Stripe
                  kezeli; a SuliBell nem lát és nem tárol bankkártya- vagy fizetési adatokat.
                </li>
                <li>
                  <b>Támogatói extrák (VIP juttatások):</b> a támogatásért cserébe köszönetként extra
                  megjelenési elemek érhetők el (például különleges színtémák, egyedi csengőhangok,
                  támogatói jelvény vagy névmegjelenítés a támogatói falon).
                </li>
                <li>
                  <b>Felhasználási keretek:</b> a támogatói juttatások kizárólag a SuliBell felületén
                  használható digitális extrák, nem átruházhatók, nem válthatók készpénzre, és az oldal
                  elérhetőségéhez kötöttek.
                </li>
              </ul>
            </section>

            <section className="legal-section">
              <h2>4. Felelősség korlátozása és rendelkezésre állás</h2>
              <p>
                Az üzemeltető mindent megtesz a pontos időmérés és a folyamatos működés érdekében, de
                nem garantálja a szolgáltatás hibamentes vagy megszakítás nélküli elérését. Az oldal
                karbantartás, frissítés vagy külső szolgáltatói (tárhely, adatbázis) hiba miatt
                ideiglenesen szünetelhet.
              </p>
            </section>

            <section className="legal-section">
              <h2>5. Szerzői jog és kapcsolat</h2>
              <p>
                A SuliBell felülete, forráskódja és egyedi grafikai elemei az üzemeltető szellemi
                tulajdonát képezik. Ha kérdésed vagy észrevételed van, írj a következő címre:{' '}
                <ContactEmailBadge />.
              </p>
            </section>
          </>
        )}

        {doc === 'adatvedelem' && (
          <>
            <div className="legal-head">
              <span className="extras-badge">GDPR • Adatkezelési tájékoztató</span>
              <h1>Adatkezelési tájékoztató</h1>
              <p className="legal-updated">Utolsó frissítés: {LEGAL_INFO.lastUpdated}</p>
            </div>

            <section className="legal-section">
              <h2>1. Ki kezeli az adataidat?</h2>
              <p>
                A SuliBell ({LEGAL_INFO.domain}) adatkezelője <b>{LEGAL_INFO.operatorName}</b> (
                {LEGAL_INFO.operatorType}). Adatkezeléssel kapcsolatos kérdésekkel és törlési
                kérelmekkel az alábbi címen érhetsz el: <ContactEmailBadge />.
              </p>
            </section>

            <section className="legal-section">
              <h2>2. Milyen adatokat kezelünk és miért?</h2>
              <ul>
                <li>
                  <b>Felhasználónév és opcionális osztály:</b> ha Játékosprofilt hozol létre, a neved
                  jelenik meg a játékok ranglistáin és (támogatás esetén) a támogatói listán.
                </li>
                <li>
                  <b>Belépési adatok és e-mail cím:</b> a fiókod védelméhez a PIN-kódod titkosított
                  kivonatát és munkamenet-azonosítót kezelünk; ha kétlépcsős megerősítéshez vagy
                  adminisztrációhoz e-mail címet adsz meg, kizárólag a fiók azonosítására és
                  biztonsági kód küldésére használjuk.
                </li>
                <li>
                  <b>Beállítások és mentett adatok:</b> a saját órarended, választott témád, hang- és
                  teljesítmény-beállításaid, játék-rekordjaid, valamint a támogatói státuszod.
                </li>
                <li>
                  <b>Közösségi interakciók:</b> önkéntesen beküldött hibajelentések, ötletek,
                  szavazatok és zenekérések.
                </li>
                <li>
                  <b>Technikai működési adatok:</b> az oldal védelméhez és a látogatottsági
                  statisztikákhoz szükséges alapvető böngésző- és munkamenet-azonosítók.
                </li>
              </ul>
            </section>

            <section className="legal-section">
              <h2>3. Hol tárolódnak az adatok?</h2>
              <p>
                A weboldal működéséhez két helyen tárolunk adatokat:
              </p>
              <ul>
                <li>
                  <b>{LEGAL_INFO.dbAuthProvider}</b> ({LEGAL_INFO.dbAuthUrl}): itt tárolódnak a
                  felhasználói profilok, a bejelentkezési és hitelesítési adatok, a ranglisták, a
                  szavazások és a szinkronizált beállítások.
                </li>
                <li>
                  <b>A saját böngésződ helyi tárhelye (localStorage):</b> itt maradnak meg a gyors
                  betöltéshez és az offline használathoz szükséges beállítások (például a téma, a
                  némítás állapota vagy a helyi órarend).
                </li>
                <li>
                  <b>{LEGAL_INFO.hostingName}</b> ({LEGAL_INFO.hostingUrl}): a weboldal tárhelyét és
                  kiszolgálását biztosítja.
                </li>
              </ul>
            </section>

            <section className="legal-section">
              <h2>4. Sütik (cookie-k) és helyi adattárolás</h2>
              <p>
                A SuliBell nem használ hirdetési vagy követősütiket. A böngészőben kizárólag az oldal
                működéséhez és a saját beállításaid megjegyzéséhez szükséges alapvető adatokat tároljuk
                (például bejelentkezési munkamenet, választott téma, némítás, saját órarend). Ezeket
                bármikor törölheted a böngésződ oldaladat-törlés beállításaiban.
              </p>
            </section>

            <section className="legal-section">
              <h2>5. Támogatások adatkezelése</h2>
              <p>
                Önkéntes támogatás esetén a fizetést a <b>{LEGAL_INFO.supportProviders}</b> dolgozza
                fel a saját adatvédelmi szabályzata szerint. A SuliBell nem kapja meg a bankkártyád
                adatait; kizárólag a támogatás tényét és a megadott nevet látjuk a támogatói juttatás
                jóváírásához.
              </p>
            </section>

            <div className="legal-callout info">
              <strong>Fiók és adatok törlése, egyéb jogok</strong>
              <p>
                Bármikor kérheted a személyes adataidhoz való hozzáférést, azok javítását vagy a{' '}
                <b>teljes fiókod és adataid törlését</b>. Ehhez írj egy rövid e-mailt a{' '}
                <ContactEmailBadge /> címre a fiókodban használt felhasználónév megadásával (és ha
                van, a megadott e-mail címmel). A törlési kérelmet legfeljebb <b>30 napon belül</b>{' '}
                teljesítjük. A böngésződben tárolt helyi adatokat bármikor te magad is törölheted a
                böngésző oldaladat-törlés funkciójával.
              </p>
            </div>
          </>
        )}

        {doc === 'impresszum' && (
          <>
            <div className="legal-head">
              <span className="extras-badge">Impresszum</span>
              <h1>Üzemeltetői és tárhelyadatok</h1>
              <p className="legal-updated">Utolsó frissítés: {LEGAL_INFO.lastUpdated}</p>
            </div>

            <section className="legal-section">
              <h2>Szolgáltatás és üzemeltető</h2>
              <dl className="legal-kv">
                <div>
                  <dt>Szolgáltatás neve</dt>
                  <dd>{LEGAL_INFO.serviceName}</dd>
                </div>
                <div>
                  <dt>Webcím</dt>
                  <dd>
                    <a href={LEGAL_INFO.domain} target="_blank" rel="noopener noreferrer">
                      {LEGAL_INFO.domain}
                    </a>
                  </dd>
                </div>
                <div>
                  <dt>Üzemeltető</dt>
                  <dd>
                    {LEGAL_INFO.operatorName} ({LEGAL_INFO.operatorType})
                  </dd>
                </div>
                <div>
                  <dt>Kapcsolati e-mail</dt>
                  <dd>
                    <ContactEmailBadge />
                  </dd>
                </div>
              </dl>
            </section>

            <section className="legal-section">
              <h2>Tárhelyszolgáltató</h2>
              <dl className="legal-kv">
                <div>
                  <dt>Szolgáltató neve</dt>
                  <dd>{LEGAL_INFO.hostingName}</dd>
                </div>
                <div>
                  <dt>Székhely / cím</dt>
                  <dd>{LEGAL_INFO.hostingAddress}</dd>
                </div>
                <div>
                  <dt>Weboldal</dt>
                  <dd>
                    <a href={LEGAL_INFO.hostingUrl} target="_blank" rel="noopener noreferrer">
                      {LEGAL_INFO.hostingUrl}
                    </a>
                  </dd>
                </div>
              </dl>
            </section>

            <section className="legal-section">
              <h2>Technikai háttérszolgáltatók</h2>
              <dl className="legal-kv">
                <div>
                  <dt>Adatbázis és bejelentkezés</dt>
                  <dd>
                    {LEGAL_INFO.dbAuthProvider} (
                    <a href={LEGAL_INFO.dbAuthUrl} target="_blank" rel="noopener noreferrer">
                      {LEGAL_INFO.dbAuthUrl}
                    </a>
                    )
                  </dd>
                </div>
                <div>
                  <dt>Önkéntes támogatások</dt>
                  <dd>{LEGAL_INFO.supportProviders}</dd>
                </div>
              </dl>
            </section>
          </>
        )}

        <footer className="legal-foot">
          <a className="btn" href="/">← Vissza a SuliBell főoldalára</a>
        </footer>
      </article>
    </main>
  )
}
