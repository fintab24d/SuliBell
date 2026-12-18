# SuliBell — Együttműködési és Biztonsági Beállítások (Tulajdonosi Útmutató)

Ez a rövid, lépésről lépésre szóló útmutató abban segít, hogyan tudod úgy bevenni az új fejlesztőtársadat a **SuliBell** webes és backend fejlesztésébe, hogy közben az éles `sulibell.com` oldal és az adatbázis teljes biztonságban maradjon.

---

## 1. GitHub: Fejlesztő meghívása és a `main` ág levédése

### A) Meghívás a repóba
1. Nyisd meg a GitHub repót: `Settings → Collaborators → Add people`.
2. Írd be a társad GitHub felhasználónevét vagy e-mail-címét, és adj neki **Write** (írási) jogosultságot (**ne** Admin-t).

### B) A `main` ág levédése (Branch Ruleset)
Így a fejlesztő **nem** tud közvetlenül az éles `main` ágra pusholni, csak külön ágon és **Pull Requesten (PR)** keresztül dolgozhat:
1. GitHub repó: `Settings → Rules → Rulesets → New ruleset → New branch ruleset`.
2. Adj neki nevet (pl. `main-vedelem`), állítsd az **Enforcement status**-t **Active**-ra.
3. **Bypass list:** Add hozzá a **Repository admin** szerepkört (hogy te tulajdonosként szükség esetén tudj gyorsjavítást tenni).
4. **Target branches:** `Add target → Include default branch` (`main`).
5. Pipáld be az alábbi szabályokat:
   - **Restrict deletions** (ne lehessen törölni a `main`-t)
   - **Require a pull request before merging** (csak PR-rel lehessen olvasztani)
   - **Require status checks to pass → Add checks:** keresd ki az **`Ellenőrzés és Build`** munkafolyamatot (a `.github/workflows/ci.yml` hozza létre az első futás után)
   - **Block force pushes** (force push tiltása)
6. Kattints a **Create** gombra.

---

## 2. Vercel: Automatikus PR Preview linkek

Ha a repó össze van kötve a Vercellel, **külön beállítás nélkül is** működik:
- Amikor a társad feltölt egy `feature/...` ágat és nyit egy Pull Requestet, a Vercel automatikusan készít neki egy egyedi teszt URL-t (pl. `sulibell-git-feature-...vercel.app`).
- Az éles `sulibell.com` csak akkor frissül, amikor te jóváhagyod (Merge) a Pull Requestet a `main` ágra.

---

## 3. Supabase: Mit adj át, és mit SOHA?

### Amit nyugodtan átadhatsz neki (`.env` fájlhoz):
- `VITE_SUPABASE_URL` (a nyilvános projekt URL)
- `VITE_SUPABASE_ANON_KEY` (a nyilvános anon/publishable kulcs — ez az RLS szabályok miatt biztonságos)
- `VITE_SCHOOL_SLUG=demo`
- `VITE_VAPID_PUBLIC_KEY` (ha push-értesítést tesztel; egyébként üresen hagyható)

### Amit **SOHA** ne adj át közvetlenül:
- `SUPABASE_ACCESS_TOKEN` (`sbp_...`) — ezzel bárki bármilyen SQL-t futtathat az éles adatbázison.
- Supabase `service_role` kulcs, Edge Function titkok (Resend API kulcs, Discord bot token, OpenAI/Gemini kulcs stb.).
- Supabase tulajdonosi fiók jelszava.

### Két biztonságos opció a backend/admin munkához:
1. **Ha csak frontend / játék / dizájn / kisebb admin feladatokon dolgozik:**
   - Hozz létre neki egy saját fiókot a Supabase `Authentication → Users` menüben, majd az oldalon az **`/admin → Csapat`** fülön adj neki csak a munkájához szükséges területeket (pl. *Közlemények*, *Szavazás* — **ne** kapjon *Teljes jogú* hozzáférést, ha nem szükséges).
2. **Ha mélyebb SQL / Edge Function fejlesztésben is segít:**
   - A legjobb megoldás, ha létrehoz egy **saját ingyenes Supabase projektet** tesztelésre (`supabase/schema.sql` + `update*.sql` alapján), és az elkészült új `supabase/updateXX.sql` fájlt Pull Requestben küldi el neked — te átnézed, majd te futtatod le élesben (`npm.cmd run sql -- supabase/updateXX.sql`).

---

## 4. Az új `💻 Fejlesztő` rang bekapcsolása az oldalon

1. Az élesítés után futtasd le az új SQL migrációt:
   ```powershell
   npm.cmd run sql -- supabase/update41.sql
   ```
2. Az oldalon az `/admin` felületen keresd ki a társad játékosprofilját, kapcsold be neki a **`Fejlesztő`** (`dev`) rangot, és állítsd be a **2FA e-mail címét**.
3. Ezzel:
   - Kap egy **`💻 Fejlesztő`** jelvényt a profilján és toplistákon.
   - Eléri a **`/teszteles`** (Tesztelő Labor) oldalt és az Admin gyorsmenüt, valamint minden prémium/teszt extrát.
   - Kötelező lesz neki a **6 számjegyű PIN + Email 2FA** belépés.
   - A kizárólag **`owner`** (Tulajdonos) funkciókat (pl. éles karbantartási függöny kapcsolása) **nem** tudja átállítani.
