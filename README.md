# Download Manager

Gestore di download per Windows: prende i download da Chrome ed Edge, scarica anche torrent e magnet,
mostra velocità e tempi, estrae gli archivi e installa gli scenari di Flight Simulator.

## Installare

1. Apri [l'ultima versione](https://github.com/lorenzobusy-art/download-manager/releases/latest) e scarica `Download-Manager-Setup-….exe`.
2. Avvialo. L'installazione non è firmata: se Windows mostra «PC protetto da Windows», premi *Ulteriori informazioni* e poi *Esegui comunque*.
3. Al primo avvio una procedura guidata sceglie le cartelle e collega il browser.

L'app controlla da sola se c'è una versione nuova, la scarica e propone di riavviare per aggiornare.

Consigliato: [7-Zip](https://www.7-zip.org/) per aprire tutti gli archivi.

## Per chi sviluppa

Serve Node.js 24 o più recente.

```
npm install
npm start      # avvia l'app
npm test       # prove
npm run dist   # crea l'installazione in release/
```

La guida completa è in [LEGGIMI.md](LEGGIMI.md).

## Componenti di terzi

I download sono eseguiti da [aria2](https://github.com/aria2/aria2) 1.37.0, programma separato distribuito
con licenza GPL-2.0 (testo in `resources/bin/win32-x64/COPYING`, sorgenti nel progetto collegato).

## Licenza

Il codice di questa app è distribuito con licenza [MIT](LICENSE).
