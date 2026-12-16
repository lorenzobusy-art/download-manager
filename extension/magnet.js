// Clic su un link magnet: va all'app. Se non risponde, si prosegue come prima.
document.addEventListener('click', (event) => {
  // isTrusted: solo clic veri dell'utente, non simulati dalla pagina.
  if (!event.isTrusted || event.defaultPrevented || event.button !== 0) return;
  const link = event.target.closest?.('a[href^="magnet:" i]');
  if (!link) return;
  event.preventDefault();
  const url = link.href;
  chrome.runtime.sendMessage({ type: 'magnet', url })
    .then((reply) => { if (!reply?.ok) location.href = url; })
    .catch(() => { location.href = url; });
});
