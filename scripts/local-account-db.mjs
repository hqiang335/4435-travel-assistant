import {DatabaseSync} from 'node:sqlite';
import {mkdirSync, readFileSync, chmodSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openAccountCheckpoints} from './account-checkpoints.mjs';

export function openAccountDatabase(filename = process.env.MANXING_DB_PATH, {snapshotDirectory} = {}) {
  if (filename && snapshotDirectory) throw Error('请在本地 SQLite 文件与云端持久化备份之间选择一种。');
  const checkpoints = snapshotDirectory ? openAccountCheckpoints(snapshotDirectory) : null;
  filename = checkpoints?.filename || filename || resolve('.data/manxing.sqlite');
  if (filename !== ':memory:') mkdirSync(dirname(filename), {recursive: true, mode: 0o700});
  const sqlite = new DatabaseSync(filename);
  if (filename !== ':memory:') chmodSync(filename, 0o600);
  sqlite.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');
  const directory = fileURLToPath(new URL('../drizzle/', import.meta.url));
  const migrations = JSON.parse(readFileSync(resolve(directory, 'meta/_journal.json'), 'utf8')).entries;
  // Acquire the write lock before reading the version. Two preview processes can share the same database.
  sqlite.exec('BEGIN IMMEDIATE');
  try {
    const version = sqlite.prepare('PRAGMA user_version').get().user_version;
    if (version > migrations.length) throw new Error('本机数据库来自更新的慢行版本');
    for (const entry of migrations.slice(version)) sqlite.exec(readFileSync(resolve(directory, entry.tag + '.sql'), 'utf8'));
    sqlite.exec('PRAGMA user_version=' + migrations.length);
    sqlite.exec('COMMIT');
  } catch (error) { sqlite.exec('ROLLBACK'); sqlite.close(); checkpoints?.close(); throw error; }

  let pending = false;
  function ensureDurable() {
    if (checkpoints && pending) {
      checkpoints.save(sqlite);
      pending = false;
    }
  }

  function prepare(sql, args = []) {
    const stmt = sqlite.prepare(sql);
    return {bind: (...values) => prepare(sql, values), first: () => stmt.get(...args),
      all: () => ({results: stmt.all(...args)}), run: () => ({meta: stmt.run(...args)})};
  }
  return {prepare, ensureDurable, close() { sqlite.close(); checkpoints?.close(); }, batch(statements) {
    ensureDurable();
    sqlite.exec('BEGIN IMMEDIATE');
    let result;
    try { result = statements.map(s => s.run()); sqlite.exec('COMMIT'); }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    if (checkpoints && result.some(row => row.meta.changes > 0)) {
      pending = true;
      ensureDurable();
    }
    return result;
  }};
}
