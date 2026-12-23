import http from 'node:http';

export const BRIDGE_PORT = 17893;
export const EXTENSION_ID = 'gkocoeiaifgeodfjaaicmjncefkhpjgo';
const MAX_BODY = 64 * 1024;

/**
 * Porta d'ingresso per l'estensione del browser, solo su questo computer.
 * Il browser non permette alle pagine web di falsificare l'origine, quindi
 * passa soltanto la nostra estensione.
 */
export function startBridge({ port = BRIDGE_PORT, onDownload, onContact = () => {}, extensionVersion = null }) {
  const server = http.createServer(async (request, response) => {
    const reply = (status, body) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    const trusted = request.headers.origin === `chrome-extension://${EXTENSION_ID}`
      && request.headers.host === `127.0.0.1:${server.address().port}`;
    if (!trusted || request.method !== 'POST') return reply(403, { error: 'Richiesta rifiutata.' });
    onContact();

    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > MAX_BODY) return reply(413, { error: 'Richiesta troppo grande.' });
        chunks.push(chunk);
      }
      const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
      if (request.url === '/ping') return reply(200, { app: 'download-manager', extensionVersion });
      if (request.url !== '/download') return reply(404, { error: 'Sconosciuto.' });
      await onDownload(body);
      return reply(200, { accepted: true });
    } catch (error) {
      return reply(422, { error: error.message });
    }
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}
