// An in-memory SQLite stand-in for the slice of Cloudflare D1 that lib/ uses, with every migration applied.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DIR = path.join(__dirname, '..', 'migrations');

module.exports = function fakeD1() {
  const db = new DatabaseSync(':memory:');
  for (const f of fs.readdirSync(DIR).sort()) db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  const counts = { queries: 0 };
  const statement = (sql, args = []) => {
    const go = (how) => { counts.queries++; return db.prepare(sql)[how](...args); };
    return {
      bind: (...a) => {
        // D1 refuses a wrong number of values, so the tests should too
        const want = Math.max(0, ...[...sql.matchAll(/\?(\d+)/g)].map((m) => +m[1]));
        if (a.length !== want) throw new Error(`Wrong number of parameter bindings (${a.length} for ${want}): ${sql}`);
        if (a.some((v) => v === undefined)) throw new Error(`undefined is not a D1 value: ${sql}`);
        return statement(sql, a);
      },
      run: async () => ({ meta: { changes: Number(go('run').changes) } }),
      first: async () => { const r = go('get'); return r ? { ...r } : null; },
      all: async () => ({ results: go('all').map((r) => ({ ...r })) }),
    };
  };
  const DB = {
    prepare: (sql) => statement(sql),
    batch: async (list) => {
      db.exec('BEGIN');
      try { const out = []; for (const s of list) out.push(await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
  return { DB, db, counts };
};
