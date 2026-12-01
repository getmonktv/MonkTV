# Sviluppo

Questi sono gli strumenti **di oggi**. Se li cambi, aggiorna questa pagina.

## Avvio

Servono Node 24, pnpm (la versione indicata in `package.json`) e ffmpeg.

```sh
pnpm install
pnpm build              # sempre dopo una modifica in packages/: le app usano dist/
pnpm fixtures           # brevi video di prova, necessari anche per i test
pnpm iptv:build         # web, Tizen e webOS in apps/iptv/web/dist/
pnpm iptv:mock          # provider finto sulla porta 4100
```

`apps/iptv/web/dist/web` è una build statica: aprila tramite un server locale. `apps/iptv/web/vite.config.ts` contiene la configurazione della build.
Per collegarla al provider finto, guarda i test in `apps/iptv/web/tests/e2e`. Per provare solo il player usa `pnpm demo`.

## Controlli

| Comando | Cosa controlla |
|---|---|
| `pnpm test` | Test unitari |
| `pnpm check` | Build, test, livelli, contenuto dei pacchetti, compatibilità e dimensioni. **Non controlla tutti i tipi** |
| `pnpm typecheck` e `pnpm lint:app` | Tipi e regole del codice dell'app, dopo `pnpm build` |
| `MONKTV_E2E_REBUILD=1 pnpm iptv:e2e` | App web e build TV nei browser, circa 3 minuti. Richiede `pnpm exec playwright install` |
| `pnpm iptv:e2e:connections` | Regola di una connessione, circa 27 minuti |
| `pnpm iptv:perf` | Prestazioni in Chromium. **Non sostituisce le prove sulle TV** |

Non c'è una CI. Se un limite di dimensione viene superato di pochi byte, può dipendere dalla versione di Node: verifica prima di cambiarlo.
I server finti (`tests/*-mock`) simulano ritardi, limiti e errori; `fixtures/iptv` genera cataloghi piccoli, grandi o enormi, sempre inventati.

## Android

Servono JDK 17, Android SDK 37, build-tools 37.0.0, NDK 27.1.12297006 e CMake 3.22.1. Gli script sono per macOS.
Cercano Java in `/opt/homebrew/opt/openjdk@17` e Android in `~/Library/Android/sdk`.

```sh
cd apps/iptv/native
scripts/apk.sh /percorso/MonkTV.apk                           # APK per telefono e TV, solo per prove
device-tests/android-ui.sh /percorso/MonkTV.apk               # tocchi sull'emulatore tuo_phone
device-tests/android-ui.sh /percorso/MonkTV.apk tuo_tv        # telecomando sull'emulatore tuo_tv
```

- Crea due emulatori arm64 con API 34: `tuo_phone` (1080×2400) e `tuo_tv` (1920×1080). Gli script usano solo `emulator-5580`, senza audio,
  **cancellano i dati dell'app** e poi lo chiudono.
- Prima di una prova genera i video con `pnpm fixtures:media` (circa 1 GB).
- Se fai una build a mano, cancella prima `apps/iptv/native/android/app/build/generated/assets`: Metro non si accorge dei pacchetti appena ricompilati.

## iPhone

Servono Xcode con il simulatore iOS e CocoaPods. Prima di usare il simulatore la prima volta:

```sh
pnpm build
cd apps/iptv/native
pnpm run prebuild:ios
ENTRY=index.ts device-tests/run.sh pods   # pod install e build dell'app normale

export SIM=<id del tuo simulatore>
device-tests/ui.sh                                            # tocchi e immagini
```

Le volte successive basta `ENTRY=index.ts device-tests/run.sh build`. L'id del simulatore si trova con `xcrun simctl list devices`.
`scripts/ipa.sh /percorso/MonkTV.ipa` crea invece un'IPA **non firmata**.

- `ui.sh` cerca CocoaPods e Ruby di Homebrew. Con `FRESH=1` riparte dalla configurazione iniziale. Non chiudere il Mac durante la prova: se va in stop,
  il risultato non vale.
- Non modificare `ios/` e `android/`: Expo li ricrea. Per cambiare la parte nativa usa `app.config.js` o `modules/`.
- **Dopo aver aggiunto un modulo nativo, controlla con `git ls-files` che sia stato salvato.** Una regola di `.gitignore` aveva già escluso un modulo Kotlin.

## Leggere i risultati

- Le immagini sono in `.build/tap-*.png`: **guardale sempre.** In passato i test contavano le richieste, ma non avevano mai aperto il
  Player. La prova con i tocchi ha mostrato 5,5 secondi senza risposta, schermo nero e una barra che non funzionava. Quella con il telecomando ha poi
  mostrato che alcune pressioni andavano perse.
- `driver.mjs`, `app-driver.mjs`, `run.sh test` e `android.sh` **non usano le schermate**: servono solo a controllare player e richieste.
- Android non riesce a leggere gli elementi di una schermata che cambia di continuo. Per questo il test mette in pausa il video.
- Sul telefono il test Android tocca punti fissi dello schermo: se cambi i comandi del player, va aggiornato.

## Se cambi gli strumenti

Prima di adottare Bun, Vite+ o altro, verifica questi punti con una build vera:

- **React Native:** Expo 58 con `react-native-tvos` 0.88.1-0 e Metro. Il gestore dei pacchetti deve collegare bene i moduli nativi e CocoaPods.
- **TV:** codice compatibile con Chromium 68, script classici, avvio da `file://` e worker con polyfill.
- **Codice separato:** ogni build deve contenere solo il player e le fonti della sua piattaforma (`pnpm test:preset-contents`).
- **Test:** devono continuare a coprire browser, worker, moduli nativi e connessioni reali del server finto.

Confronta installazione, build, test, dimensione e velocità di avvio. Togli gli strumenti che non portano un vantaggio misurabile.
