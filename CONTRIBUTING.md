# SuliBell — Fejlesztői Útmutató (`CONTRIBUTING.md`)

Üdv a **SuliBell** webes és backend fejlesztésében! Ez az útmutató a helyi beüzemelést, a kódfelépítést és a közös Git/PR munkafolyamatot foglalja össze.

> [!NOTE]
> A natív Android alkalmazás külön projektben készül — ebben a repóban a **webes PWA** (`React 18 + TypeScript + Vite`) és a **Supabase backend** (`SQL migrációk` + `Edge Functions`) fejlesztése zajlik.

---

## 1. Előfeltételek

- **Node.js 22+** és **npm** (`node -v`)
- **Git**
- (Opcionális backendhez) **Supabase CLI**

---

## 2. Helyi indítás

1. Klónozd a repót és lépj be a mappába:
   ```bash
   git clone https://github.com/fintab24d/SuliBell.git
   cd SuliBell
   ```
2. Másold le a környezeti változó sablont `.env` néven, és töltsd ki a kapott értékekkel:
   ```bash
   cp .env.example .env
   ```
3. Telepítsd a függőségeket:
   ```bash
   npm install
   ```
4. Indítsd el a fejlesztői szervert (`http://localhost:5173`):
   ```bash
   npm run dev
   ```

---

## 3. Ellenőrzés és Build

Minden nagyobb módosítás után és **minden Pull Request előtt** futtasd le az alábbi két parancsot:

```bash
npm run check
npm run build
```

- `npm run check`: Futtatja a motor- és üzleti logikai teszteket (`scripts/check-engine.ts`).
- `npm run build`: TypeScript típusellenőrzés (`tsc`) és éles Vite csomagolás (`vite build`).

---

## 4. Projektfelépítés

| Útvonal | Szerepe |
|---|---|
| `src/` | Főoldal (`App.tsx`), Admin (`Admin.tsx`), Tesztlabor (`TestLab.tsx`), Aréna/játékok (`Arena.tsx`, `SnakeGame.tsx`, `Rest.tsx`, `WeekendArcade.tsx`), TV nézet (`/display`), stílusok (`index.css`). |
| `src/lib/` | Tiszta logikai modulok (csengetési motor, szüneti/órai játékkorlátok, rangok, fiókszinkron, Discord/rádió/szavazás segédek). |
| `src/pages/` | Aloldalak (`GamesPage.tsx`, `MediaPage.tsx`, `VotePage.tsx`). |
| `public/` | Statikus fájlok, ikonok, Service Worker (`sw.js`), nyomtatható extrák (`public/extrak-fajlok/`). |
| `scripts/` | Automatikus tesztek (`check-engine.ts`) és SQL migrációfuttató (`run-sql.mjs`). |
| `supabase/` | Idempotens adatbázis-migrációk (`update.sql`, `update2.sql` ... `update41.sql`) és Edge Functions (`supabase/functions/`). |
| `docs/` | Tulajdonosi és üzemeltetési dokumentációk. |

---

## 5. Git munkafolyamat és szabályok

1. **Mindig külön ágon dolgozz**, soha ne közvetlenül a `main` ágon:
   ```bash
   git checkout main
   git pull
   git checkout -b feature/rovid-leiras
   ```
   (Hibajavításnál: `fix/rovid-leiras`.)
2. **Commit üzenetek nyelve:** Minden `git commit` üzenet **magyar nyelven** készüljön, tömören összefoglalva a változtatást.
3. **Pull Request (PR):**
   - Ha elkészültél és lefutott az `npm run check` + `npm run build`, pushold az ágad, és nyiss egy Pull Requestet a `main` felé.
   - A GitHub Actions CI (`Ellenőrzés és Build`) automatikusan leellenőrzi a PR-t, a Vercel pedig készít hozzá egy **Preview linket**, ahol élőben tesztelhető a módosítás az élesítés előtt.
4. **Adatbázis-változások (`supabase/`):**
   - Meglévő `updateXX.sql` fájlt **ne írj felül** — minden sémamódosításhoz hozz létre egy új, soron következő `supabase/updateXX.sql` fájlt (pl. `update42.sql`), idempotens módon (`create or replace`, `if not exists`).
   - Az éles adatbázison a tulajdonos futtatja le a jóváhagyott migrációkat.
5. **Biztonság:**
   - `.env` fájlt, API kulcsot, webhook URL-t, tokent vagy jelszót **soha** ne commitolj a kódtárba!
