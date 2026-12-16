// popup.js – manages storage, status and message communication

// Utility: set status text and CSS class
function setStatus(text, ok) {
  const statusEl = document.getElementById('status');
  statusEl.textContent = text;
  statusEl.classList.toggle('ok', ok);
  statusEl.classList.toggle('off', !ok);
}

// Utility: set hint text
function setHint(text) {
  const hintEl = document.getElementById('hint');
  hintEl.textContent = text;
}

// Read stored enabled flag and update checkbox
function loadEnabled() {
  chrome.storage.local.get({ enabled: true }, (items) => {
    const checkbox = document.getElementById('enabled');
    if (checkbox) {
      checkbox.checked = items.enabled;
    }
  });
}

// Store checkbox state on change
function initCheckbox() {
  const checkbox = document.getElementById('enabled');
  if (!checkbox) return;
  checkbox.addEventListener('change', () => {
    chrome.storage.local.set({ enabled: checkbox.checked });
  });
}

// Query background for connection status
function checkConnection() {
  chrome.runtime.sendMessage({ type: 'status' }, (response) => {
    if (chrome.runtime.lastError || !response || response.connected !== true) {
      setStatus('App non raggiungibile', false);
      setHint('Apri Download Manager. Nel frattempo scarica il browser.');
    } else {
      setStatus('App collegata', true);
      setHint('');
    }
  });
}

// Initialize when DOM ready
document.addEventListener('DOMContentLoaded', () => {
  loadEnabled();
  initCheckbox();
  checkConnection();
});

// Esito dell'ultimo download visto dall'estensione.
chrome.storage.local.get({ last: null }, ({ last }) => {
  const time = last && new Date(last.time).toLocaleTimeString('it-IT');
  document.getElementById('last').textContent = last
    ? `Ultimo download (${time}, ${last.site}): ${last.text}`
    : 'Nessun download visto finora.';
});
