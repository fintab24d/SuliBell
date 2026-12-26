import { memo } from 'react'
import Arena from '../Arena'
import { PollCard, usePoll } from '../Poll'
import RestMode from '../Rest'
import { PlayerProfileCard } from '../PlayerProfileCard'
import type { Phase } from '../lib/engine'

export interface GamesPageProps {
  schoolId?: string
  day: string
  phase: Phase
  reason?: string
  breakKey?: string
  breakTotalSec?: number
  sound: boolean
  restEnabled: boolean
  restEv?: { icon: string; days: number; hours: number; mins: number; note: string }
}

const GamesPage = memo(function GamesPage({
  schoolId,
  day,
  phase,
  reason,
  breakKey,
  breakTotalSec,
  sound,
  restEnabled,
  restEv,
}: GamesPageProps) {
  const { poll, counts: pollCounts } = usePoll(schoolId)
  const showRest = phase === 'closed' && restEnabled

  return (
    <div className="page-grid page-games">
      {showRest ? (
        <>
          <div className="dash-col">
            <PlayerProfileCard schoolId={schoolId} compact />
            <RestMode tv={false} schoolId={schoolId} reason={reason} day={day} ev={restEv} sound={sound} />
            {poll && <PollCard poll={poll} counts={pollCounts} tv={false} />}
          </div>
          <div className="dash-col">
            <Arena
              schoolId={schoolId}
              day={day}
              phase={phase}
              breakKey={breakKey}
              breakTotalSec={breakTotalSec}
              sound={sound}
            />
          </div>
        </>
      ) : (
        <>
          <div className="dash-col">
            <PlayerProfileCard schoolId={schoolId} compact />
            <Arena
              schoolId={schoolId}
              day={day}
              phase={phase}
              breakKey={breakKey}
              breakTotalSec={breakTotalSec}
              sound={sound}
            />
          </div>
          <div className="dash-col">
            <section className="panel gamestore-banner-card">
              <div className="tag" style={{ marginBottom: 6 }}>🕹️ SuliBell Játéktár</div>
              <h3 style={{ margin: '0 0 6px', fontSize: '1.08rem' }}>Nagyobb PC-s &amp; mobilos játékok</h3>
              <p className="meta" style={{ margin: '0 0 12px' }}>
                Fedezd fel a külön oldalakon futó nagyobb játékokat (köztük a Suli-Frontot és a Büfé Tycoont) és a telefonos appba szánt címeket!
              </p>
              <a className="cta" href="/jatektar" style={{ textDecoration: 'none', display: 'inline-flex' }}>
                Játéktár megnyitása →
              </a>
            </section>
            {poll && <PollCard poll={poll} counts={pollCounts} tv={false} />}
            <section className="panel page-hint-card">
              <div className="tag" style={{ marginBottom: 6 }}>🎮 Játékok, Rotáló Hétvége &amp; Bajnokság</div>
              <p className="meta" style={{ margin: 0 }}>
                A Neon Snake már minden nap elérhető a Mini-Arénában külön napi toplistával! Hétvégén 5 különleges minijáték rotálódik hetente (SuliDínó, Flappy Bell, Falbontó, Felhő-ugró, Űrvédő), a szünetekben ünnepi fogó-játék vár, a bajnokok pedig exkluzív jutalmakat kapnak.
              </p>
            </section>
          </div>
        </>
      )}
    </div>
  )
})

export default GamesPage
