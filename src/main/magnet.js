export function parseMagnet(text) {
  if (typeof text !== 'string') {
    throw new Error('Link magnet non valido.');
  }
  const trimmed = text.trim();
  if (!/^magnet:\?/i.test(trimmed)) {
    throw new Error('Link magnet non valido.');
  }
  const queryString = trimmed.replace(/^magnet:\?/i, '');
  let params;
  try {
    params = new URLSearchParams(queryString);
  } catch {
    throw new Error('Link magnet non valido.');
  }
  const xtValues = params.getAll('xt');
  let found = null;
  for (const xt of xtValues) {
    if (!/^urn:btih:/i.test(xt)) continue;
    const hash = xt.substring(9); // after 'urn:btih:'
    if (/^[a-fA-F0-9]{40}$/.test(hash)) {
      found = hash.toLowerCase();
      break;
    }

    if (/^[a-zA-Z2-7]{32}$/.test(hash)) {
      // decode base32 to hex
      const base32Alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
      const upper = hash.toUpperCase();
      let buffer = 0;
      let bits = 0;
      const bytes = [];
      for (const ch of upper) {
        const val = base32Alphabet.indexOf(ch);
        if (val === -1) {
          throw new Error('Link magnet non valido.');
        }
        buffer = (buffer << 5) | val;
        bits += 5;
        while (bits >= 8) {
          bits -= 8;
          const byte = (buffer >> bits) & 0xff;
          bytes.push(byte);
        }
      }
      found = Buffer.from(bytes).toString('hex');
      break;
    }
  }
  if (!found) {
    throw new Error('Link magnet non valido.');
  }
  const nameRaw = params.get('dn');
  let name = null;
  if (nameRaw !== null) {
    const trimmedName = nameRaw.trim();
    if (trimmedName.length > 0) {
      name = trimmedName;
    }
  }
  return { infoHash: found, name };
}
