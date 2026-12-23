// Passa i download del browser all'app. Se l'app non c'è, il browser fa come sempre.
const APP = 'http://127.0.0.1:17893';
const MENU = 'scarica-con-dm';
const recentPosts = new Map();

async function callApp(path, body, timeout) {
  const response = await fetch(APP + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(timeout),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

/**
 * Se l'app ha una versione dell'estensione diversa da questa, si ricarica da sola
 * (una volta sola per versione, per non ripetersi se la cartella non è aggiornata).
 */
async function checkVersion() {
  const { extensionVersion } = await callApp('/ping', {}, 2000);
  const mine = chrome.runtime.getManifest().version;
  if (!extensionVersion || extensionVersion === mine) return;
  const { reloadedFor } = await chrome.storage.local.get({ reloadedFor: null });
  if (reloadedFor === extensionVersion) return;
  await chrome.storage.local.set({ reloadedFor: extensionVersion });
  chrome.runtime.reload();
}
checkVersion().catch(() => {}); // app spenta: niente da fare
chrome.runtime.onStartup.addListener(() => checkVersion().catch(() => {}));

const isEnabled = async () => (await chrome.storage.local.get({ enabled: true })).enabled;

async function handOff({ url, filename, referrer, size, storeId }) {
  let cookie = '';
  if (/^https?:/i.test(url)) {
    const cookies = await chrome.cookies.getAll({ url, ...(storeId && { storeId }) });
    cookie = cookies.map((item) => `${item.name}=${item.value}`).join('; ');
  }
  await callApp('/download', { url, filename, referrer, size, cookie, userAgent: navigator.userAgent }, 15000);
}

// I download nati da un modulo inviato (POST) non si possono ripetere: restano al browser.
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    for (const [url, time] of recentPosts) if (Date.now() - time > 60000) recentPosts.delete(url);
    if (details.method === 'POST') recentPosts.set(details.url, Date.now());
  },
  { urls: ['<all_urls>'], types: ['main_frame', 'sub_frame'] },
);

/** Annota l'esito dell'ultimo download (solo il sito, non l'indirizzo): lo mostra il riquadro. */
function remember(item, text) {
  let site = '';
  try {
    const url = new URL(item.finalUrl || item.url);
    site = url.hostname || url.protocol;
  } catch {
    // indirizzo illeggibile
  }
  return chrome.storage.local.set({ last: { site, text, time: Date.now() } });
}

/** Perché questo download deve restare al browser, oppure null. */
async function reasonToSkip(item, url) {
  if (item.byExtensionId) return 'avviato da un’altra estensione';
  if (item.incognito) return 'finestra in incognito';
  if (!/^(https?|ftp):/i.test(url)) return 'il file è creato dalla pagina stessa';
  if (recentPosts.has(url) || recentPosts.has(item.url)) return 'parte dall’invio di un modulo';
  if (!(await isEnabled())) return 'passaggio all’app disattivato';
  return null;
}

async function intercept(item) {
  if (item.state !== 'in_progress') return;
  const url = item.finalUrl || item.url;
  const reason = await reasonToSkip(item, url);
  if (reason) {
    await remember(item, `Lasciato al browser: ${reason}.`);
    return;
  }
  await handOff({ url, filename: item.filename, referrer: item.referrer, size: item.totalBytes });
  await chrome.downloads.cancel(item.id);
  await chrome.downloads.erase({ id: item.id });
  await remember(item, 'Passato all’app.');
}

// Il browser aspetta suggest() prima di completare: c'è il tempo di sentire l'app.
chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  intercept(item)
    .catch((error) => {
      console.warn('Download lasciato al browser:', error.message);
      return remember(item, `Lasciato al browser: ${error.message}`);
    })
    .finally(() => {
      try {
        suggest();
      } catch {
        // il download è già stato annullato
      }
    });
  return true;
});

chrome.runtime.onMessage.addListener((message, _sender, respond) => {
  if (message?.type === 'status') {
    callApp('/ping', {}, 1500).then(() => respond({ connected: true }), () => respond({ connected: false }));
    return true;
  }
  if (message?.type === 'magnet' && /^magnet:/i.test(message.url)) {
    isEnabled()
      .then(async (enabled) => {
        if (!enabled) return false;
        await callApp('/download', { url: message.url }, 15000);
        return true;
      })
      .then((ok) => respond({ ok }), () => respond({ ok: false }));
    return true;
  }
  return false;
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({ id: MENU, title: 'Scarica con Download Manager', contexts: ['link', 'image', 'video', 'audio'] });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  const url = info.menuItemId === MENU && (info.linkUrl || info.srcUrl);
  if (!url) return;
  try {
    if (tab?.incognito) throw new Error('In incognito i download restano al browser.');
    await handOff({ url, referrer: info.pageUrl });
    chrome.action.setBadgeText({ text: '' });
  } catch (error) {
    chrome.action.setBadgeText({ text: '!' });
    chrome.action.setTitle({ title: `Download Manager: ${error.message}` });
  }
});
