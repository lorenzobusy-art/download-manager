/** Nome del file indicato dal server nell'intestazione Content-Disposition. */
export function nameFromDisposition(header) {
  const encoded = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(header ?? '');
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim());
    } catch {
      // codifica rotta: si prova la forma semplice
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(header ?? '');
  return plain ? (plain[1] ?? plain[2]).trim() || null : null;
}

/** Chiede nome e dimensione prima di scaricare. Se il server non risponde, pazienza. */
export async function probe(url) {
  const result = { url, name: null, size: 0 };
  let address;
  try {
    address = new URL(url);
  } catch {
    return result;
  }
  const last = address.pathname.split('/').pop();
  try {
    result.name = decodeURIComponent(last) || null;
  } catch {
    result.name = last || null;
  }
  if (!/^https?:$/.test(address.protocol)) return result;
  try {
    const response = await fetch(address, { method: 'HEAD', signal: AbortSignal.timeout(4000) });
    if (!response.ok) return result;
    result.name = nameFromDisposition(response.headers.get('content-disposition')) ?? result.name;
    result.size = Number(response.headers.get('content-length')) || 0;
  } catch {
    // offline o server che rifiuta HEAD
  }
  return result;
}
