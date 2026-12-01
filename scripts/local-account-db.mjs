import {DatabaseSync} from 'node:sqlite';
import {mkdirSync, readFileSync, chmodSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export function openAccountDatabase(filename = process.env.MANXING_DB_PATH || resolve('.data/manxing.sqlite')) {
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
  } catch (error) { sqlite.exec('ROLLBACK'); sqlite.close(); throw error; }

  function prepare(sql, args = []) {
    const stmt = sqlite.prepare(sql);
    return {bind: (...values) => prepare(sql, values), first: () => stmt.get(...args),
      all: () => ({results: stmt.all(...args)}), run: () => ({meta: stmt.run(...args)})};
  }
  return {prepare, close: () => sqlite.close(), batch(statements) {
    sqlite.exec('BEGIN IMMEDIATE');
    try { const result = statements.map(s => s.run()); sqlite.exec('COMMIT'); return result; }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  }};
}
