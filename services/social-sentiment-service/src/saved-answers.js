import fs from 'node:fs';
import path from 'node:path';

/** Answers kept as small JSON files, so they survive a restart: get(key) -> { at, data } or undefined. */
export function createSavedAnswers(dir, onError = () => {}) {
  const file = (key) => path.join(dir, `${encodeURIComponent(key)}.json`);
  return {
    get(key) {
      try {
        return JSON.parse(fs.readFileSync(file(key), 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') onError(error);
        return undefined;
      }
    },
    set(key, entry) {
      try {
        fs.mkdirSync(dir, { recursive: true });
        const tmp = `${file(key)}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(entry));
        fs.renameSync(tmp, file(key));
      } catch (error) {
        onError(error); // a full or read-only disk loses the saving, not the answer
      }
    }
  };
}
