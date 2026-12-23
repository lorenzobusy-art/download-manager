# Download Manager

Gestore di download per Windows e macOS: prende i download da Chrome ed Edge, scarica anche torrent e magnet,
mostra velocità e tempi, estrae gli archivi e installa gli scenari di Flight Simulator.

## Installare su Windows

1. Apri [l'ultima versione](https://github.com/lorenzobusy-art/download-manager/releases/latest) e scarica `Download-Manager-Setup-….exe`.
2. Avvialo. L'installazione non è firmata: se Windows mostra «PC protetto da Windows», premi *Ulteriori informazioni* e poi *Esegui comunque*.
3. Al primo avvio una procedura guidata sceglie le cartelle e collega il browser.

L'app controlla da sola se c'è una versione nuova, la scarica e propone di riavviare per aggiornare.

Consigliato: [7-Zip](https://www.7-zip.org/) per aprire tutti gli archivi.

## Installare su Mac

Serve macOS 12 o più recente.

1. Dalla [stessa pagina](https://github.com/lorenzobusy-art/download-manager/releases/latest) scarica `Download-Manager-…-mac-arm64.dmg` (Apple Silicon) o `…-mac-x64.dmg` (Intel).
2. Apri il file e trascina l'app in *Applicazioni*.
3. L'app non è firmata da Apple e macOS può dire che è «danneggiata». Apri *Terminale*, incolla questo comando e poi avvia l'app:

   ```
   xattr -cr "/Applications/Download Manager.app"
   ```

Su Mac l'app avvisa quando c'è una versione nuova, ma va scaricata e installata a mano.
L'estensione funziona con Chrome ed Edge (non con Safari). Facoltativo, per gli archivi: `brew install sevenzip`
(questa versione non apre i RAR: li apre il programma di sistema, che con i RAR divisi in parti può non riuscire).

## Per chi sviluppa

Serve Node.js 24 o più recente.

```
npm install
npm start      # avvia l'app
npm test       # prove
npm run dist   # crea l'installazione in release/
```

Su Mac, prima di `npm start` o `npm test`, compila aria2 con `bash scripts/build-aria2-mac.sh`; `npm run dist:mac` crea i file `.dmg`.

La guida completa è in [LEGGIMI.md](LEGGIMI.md).

## Componenti di terzi

I download sono eseguiti da [aria2](https://github.com/aria2/aria2) 1.37.0, programma separato distribuito
con licenza GPL-2.0 (testo in `resources/bin/win32-x64/COPYING`, sorgenti nel progetto collegato). Su Mac è compilato da quei sorgenti con `scripts/build-aria2-mac.sh`.

## Licenza

Il codice di questa app è distribuito con licenza [MIT](LICENSE).
