import fs from 'node:fs';
import path from 'node:path';

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    // Un file illeggibile viene messo da parte invece di essere sovrascritto.
    if (error.code !== 'ENOENT') fs.renameSync(file, `${file}.corrotto-${Date.now()}`);
    return fallback;
  }
}

/** Scrittura atomica: un'interruzione non lascia mai il file a metà. */
export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
  fs.renameSync(`${file}.tmp`, file);
}
