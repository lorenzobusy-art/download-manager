# Download Manager

1. **Installazione**: eseguire il file *release\Download-Manager-Setup-0.7.0.exe*. Prima chiudere eventuali istanze avviate con *npm start*.

2. **Estensione per il browser (Chrome ed Edge)**: aprire `edge://extensions` o `chrome://extensions`, attivare *Modalità sviluppatore*, premere *Carica estensione non pacchettizzata* e scegliere la cartella `%LOCALAPPDATA%\Programs\download-manager\resources\extension`. Se l’app è chiusa, i download vengono eseguiti normalmente dal browser; i download in incognito rimangono nel browser.

3. **Uso**: incollare un indirizzo web o un link magnet e premere *Scarica*; scegliere *Apri .torrent* o trascinare un file .torrent nella finestra. Chiudere la finestra mantiene l’app in esecuzione accanto all’orologio di Windows; per uscire usare *Esci* dall’icona. La barra fluttuante può essere spostata ovunque; il pulsante 📌 la blocca.

Al primo avvio una procedura guidata accompagna la scelta delle cartelle e il collegamento del browser; si può rivedere dalle Impostazioni.

4. **Impostazioni** (pulsante *Impostazioni*): cartella di download, download contemporanei (da 1 a 10, gli altri in coda), tema, barra fluttuante, notifiche e suono, apertura della cartella a fine download, richiesta di estrazione degli archivi (zip, rar, 7z, tar), una o più cartelle scenari (con "È uno scenario: estrai e sposta" lo scenario finisce lì, archivio e avanzi sono eliminati definitivamente), avvio con Windows, pulizia settimanale (chiede sempre conferma) di ciò che è più vecchio di N giorni, 0 = tutto.

5. **Sicurezza dei file**: i file esistenti non vengono sovrascritti; in caso di duplicati viene chiesto prima. Eliminando si sceglie tra Cestino ed eliminazione definitiva. Ciò che l’app elimina da sola dopo l’estrazione ("Estrai ed elimina" e scenari) è eliminato definitivamente. L’elenco mostra anche i file della cartella non scaricati dall’app, che la pulizia e "Elimina tutto" possono includere.

6. **Per chi sviluppa**: `npm start` avvia l’app, `npm test` esegue i test, `npm run dist` costruisce l’installer.
## Pubblicare una versione nuova

1. Alza `version` in `package.json` (`npm version patch --no-git-tag-version`).
2. Fai commit, poi crea e invia l'etichetta: `git tag v0.7.1` e `git push origin main v0.7.1`.
3. GitHub prova i test, crea l'installazione e la pubblica; le app installate la trovano da sole.
