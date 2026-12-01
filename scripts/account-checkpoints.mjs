import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const pattern = /^(\d{15})-([a-f0-9]{64})\.sqlite$/;
const checksum = bytes => createHash('sha256').update(bytes).digest('hex');

// The Studio mount is object storage. Only closed, immutable SQLite images go there.
// The live database, WAL and locks stay on a local filesystem. Run one replica per directory.
export function openAccountCheckpoints(directory) {
  try { mkdirSync(directory, {mode:0o700}); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const list = () => readdirSync(directory).filter(name => pattern.test(name)).sort().reverse();
  const files = list();
  let latestSeen = files[0], lastGood, attempted;
  const working = mkdtempSync(join(tmpdir(), 'manxing-workspace-'));
  const filename = join(working, 'active.sqlite');
  const image = join(working, 'committed.sqlite');
  const close = () => rmSync(working, {recursive:true, force:true});

  try {
    for (const name of files) {
      const bytes = readFileSync(join(directory, name));
      if (checksum(bytes) !== pattern.exec(name)[2]) continue; // An interrupted upload may have left a partial image.
      writeFileSync(filename, bytes, {mode:0o600});
      lastGood = name;
      break;
    }
    if (files.length && !lastGood) throw Error('工作区备份无法校验，请恢复备份后再启动。');
  } catch (error) { close(); throw error; }

  return {filename, close, save(sqlite) {
    const files = list();
    if (files[0] !== latestSeen && (!attempted || files[0] !== attempted)) {
      throw Error('工作区备份已在其他位置更改，请检查持久化存储并使用单实例运行。');
    }
    const generation = Math.max(Date.now(), Number((files[0] || '').slice(0,15)) + 1);
    try {
      sqlite.prepare('VACUUM INTO ?').run(image);
      const bytes = readFileSync(image);
      const hash = checksum(bytes);
      attempted = String(generation).padStart(15,'0') + '-' + hash + '.sqlite';
      const path = join(directory, attempted);
      writeFileSync(path, bytes, {flag:'wx', mode:0o600, flush:true});
      if (checksum(readFileSync(path)) !== hash) throw Error('云端工作区备份校验失败');
      latestSeen = attempted;
      const previous = lastGood;
      lastGood = attempted;
      attempted = undefined;
      for (const name of files) {
        if (name === previous) continue;
        try { rmSync(join(directory, name)); } catch { /* Retention can retry after the next save. */ }
      }
    } finally { rmSync(image, {force:true}); }
  }};
}
