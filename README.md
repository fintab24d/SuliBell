# SuliBell 🔔
> **Iskolai valós idejű csengetési, tájékoztatási és közösségi rendszer**  
> *Hivatalos weboldal:* [www.sulibell.com](https://www.sulibell.com)  
> *Copyright © 2026 Finta Benjámin (SuliBell). Minden jog fenntartva (All Rights Reserved).*

A **SuliBell** másodperc pontosan mutatja a tanítási órákat, szüneteket és az órarendi változásokat, és élménnyé teszi az iskolai mindennapokat diákoknak, tanároknak és az iskola vezetőségének. Böngészőből, telepíthető PWA-ként és natív Android alkalmazásként is elérhető.

> [!TIP]
> **Iskolai gépekről is megy!** Mivel tanítás alatt a telefonokat le kell adni, a SuliBell telepítés nélkül, közvetlenül a [www.sulibell.com](https://www.sulibell.com) címen is használható az informatikatermek gépein.

---

## 🚀 Oldalak és nézetek

| Útvonal | Leírás |
|---|---|
| `/` | Főoldal: Bento dashboard, élő számláló, közlemények, zenegép, aréna, hangulatfal. Láblécben: Telepítés, Extrák, Discord, Szavazás, Tesztlabor, Adminisztráció linkek. |
| `/display` | Folyosói TV-kijelző: görgetésmentes, nagy betűs, nagy távolságból olvasható nézet, híradós szövegpörgetéssel a hosszú szövegekhez, telepítési linkkel (`/telepites`). Megjelenése az adminból központilag vezérelhető. |
| `/admin` | Letisztult, menüpontos adminisztrációs felület (csengetési rendek, változások, menük, közlemények, zenegép, toplista- és szómoderáció, TV-beállítások, verzió, rangok). |
| `/teszteles` | **Tesztelő Labor** (csak Tesztelő rangúaknak, adminoknak és a tulajdonosnak): szimulációs környezet időléptetéssel, időjárás- és változás-teszteléssel, valamint béta funkciók előzetes kipróbálásával. A régi `/teszt` ide irányít át. |
| `/telepites` | Telepítési oldal: Androidon „Hamarosan” felirat a natív alkalmazásról, emellett PWA-telepítés (Android/PC) és iPhone-útmutató. |
| `/extrak` | Extrák: később itt lesznek a nyomtatható naptárak és könyvjelzők (jelenleg „Hamarosan” és előzetes kép; a kép és a felirat az adminból módosítható). |
| `/szavazas` | Aktuális szavazás kitöltése (pl. QR-kódról). |

---

## ✨ Kiemelt funkciók

### 🕒 Élő csengetési számláló
- LED-neon számlap színkódolt ívvel (óra, szünet, tanítás előtt/után), az utolsó 10 másodpercben pulzáló animációval és csengetési fényhullámmal.
- Modern, többhangos iskolai harangjáték be- és kicsengetéskor.
- Okos órarend-követés: az elmaradó órák áthúzva jelennek meg, a szünet-visszaszámláló átugorja őket.
- Élő időmutatás a böngészőfül címében akkor is, ha a fül a háttérben van.
- **Fókusz mód** (animált be- és kilépéssel), nagy és kompakt méretben is.

### 📚 Személyes órarend
- Saját tantárgyak és termek hetente, AI-alapú felismeréssel bemásolt szövegből vagy leírásból.
- A számlap és napirend a saját tantárgyat és termet mutatja.

### 📣 Közlemények és Discord-szinkron
- Admin felületről és Discordról is érkezhetnek közlemények, **képekkel együtt**.
- A Discord közlemények felülíródnak az újabb közleményekkel, a lejárt közlemények eltűnnek.

### 🎵 Szüneti zenegép és SuliRádió
- Zenekérés űrlapon és Discordon, egy ember = egy szavazat, kötelező névvel (nincs névtelen beküldés).
- Működési idő: **07:40–15:30** (a SuliRádió is ebben az idősávban szól). Központi, szerveridőhöz szinkronizált lejátszás.
- Automatikus moderáció: trágár- és NSFW-szűrő, admin által szerkeszthető tiltott szavak, YouTube korhatár- és beágyazás-ellenőrzés (csak a kifejezett korhatáros tartalmakat tiltja).
- Lejátszott számok automatikus törlése, napváltáskor tiszta lap.
- SuliDJ: élő zenevezérlés DJ-jogosultsággal.

### ⚡ Szüneti Mini-Aréna és játékok
- **Neon Reflex**, **Napi Villám-Kvíz** és **Snake**, mindegyikben választható **nehézségi fokozattal**.
- Szünetenként 1 játék, kötelező név (névtelen vagy trágár névvel nem lehet játszani), napi iskolai toplista, extrém pontszámok is felkerülnek.
- Heti/havi Nagy Győztes bajnokság jutalmakkal, admin által moderálható toplista.
- Pihenő mód hétvégén és szünetekben, hetente rotálódó hétvégi minijátékokkal.
- Játék közben a fókusz ablak elrejti a zavaró elemeket.

### 👤 Fiókok, PIN és 2FA
- Központi PIN-es játékosprofil: VIP, fiókadatok és személyes órarend a fiókhoz kötve, eszközök között szinkronban.
- **6 jegyű PIN** és **kötelező e-mailes kétlépcsős azonosítás** (feladó: `noreply@sulibell.com`) a magasabb rangoknak: moderátor, admin, tesztelő, tulajdonos.
- Rangok: Tulajdonos, Főadmin, Admin, Moderátor, Tesztelő, DJ, Támogató (VIP).

### 🎄 Skinek, ünnepi témák és adventi naptár
- Több téma és skin (neon, északi fény, mézeskalács, automata évszakos skin stb.), az ünnepi reakciók a skin naptári időszakához igazodnak.
- Karácsonyi dekoráció, hóesés, 26 napos adventi naptár (fiókhoz szinkronizálva), télisszünet-visszaszámláló, újévi show.
- Támogatói fal és VIP feloldások Ko-fi támogatásokkal.

### 🧪 Béta kiadási rendszer
- Az új funkciók először csak a `/teszteles` oldalon érhetők el, majd az admin egy kapcsolóval élesíti őket mindenkinek.

### 🌧️ Időjárás és hangulat
- Helyi időjárás az **Open-Meteo** szolgáltatásból, valódi csapadékeffektekkel (eső, hó, vihar).
- Élő hangulatfal és emoji-eső reakciók a főoldalon és a folyosói kijelzőn.

### 💬 Discord integráció
- Kétirányú kapcsolat Supabase Edge Functionnel (`discord-bridge`): közlemények, zenekérések (reakció = szavazat), ötletek, hibajelentések, verzióértesítések.
- Fejlesztői csatornák: GitHub commit és Vercel deploy értesítések, frissítési napló, bot-napló.

### 📱 PWA és push értesítések
- Telepíthető Androidra, iOS-re és asztali gépre, offline is elindul.
- Web Push értesítések órarendi változásokról, automatikus frissítés új verzió esetén (admin és tesztlabor oldalon nincs kényszerű újratöltés).

### 🤖 Natív Android alkalmazás
- Jetpack Compose + Material 3 alkalmazás (`com.sulibell.app`), a weboldal stílusában, közvetlenül a Supabase backendre kötve: visszaszámláló, csengetési rend, ranglista és profil, beállítások.
- Natív 4×2-es kezdőképernyő-widget, amely internet nélkül is visszaszámol, és minden csengetéskor frissül; kicsengetés előtti értesítések.
- **Állapot: fejlesztés alatt.** A `/telepites` oldal addig a „Hamarosan” feliratot mutatja, a letöltés később kerül ki.

---

## 🛠️ Technológiai háttér

- **Frontend:** React 18, TypeScript, Vite
- **Hosztolás:** Vercel ([www.sulibell.com](https://www.sulibell.com))
- **Backend:** Supabase (PostgreSQL, Realtime, Row-Level Security, Edge Functions, e-mailes 2FA)
- **Stílus:** saját CSS3 (neon glow, glassmorphism, tabular numbers, reszponzív Bento rács)
- **Effektek:** kétrétegű HTML5 Canvas részecskemotor
- **Időjárás:** Open-Meteo API
- **Android:** Kotlin, Jetpack Compose, supabase-kt, DataStore, AppWidgetProvider, AlarmManager

### Fejlesztés

```bash
npm install
npm run dev      # fejlesztői szerver: http://localhost:5173
npm run check    # motor-tesztek
npm run build    # típusellenőrzés + éles build
```


---

## 🔒 Szerzői jogi és licenc nyilatkozat

**Ez a projekt zárt forráskódú, saját tulajdonú szoftver (Proprietary / All Rights Reserved).**  
**Szerző és kizárólagos tulajdonos:** Finta Benjámin (2026)

A SuliBell teljes forráskódja, felhasználói felülete, designja, egyedi grafikái és adatbázis-struktúrája szerzői jogi védelem alatt áll.

- **SZIGORÚAN TILOS** a forráskód vagy annak részeinek másolása, sokszorosítása, forkolása, újrahasznosítása vagy újrahostolása a szerző (**Finta Benjámin**) előzetes írásos engedélye nélkül.
- A GitHub repository megtekinthetősége kizárólag a kód áttekintésére szolgál, **nem jelent nyílt forráskódú licencet (Open Source)**, és nem jogosít fel a projekt használatára vagy terjesztésére.
- Részletes jogi nyilatkozat a [LICENSE](LICENSE) fájlban olvasható.
</Content>
