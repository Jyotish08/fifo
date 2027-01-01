import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import worker from '../worker/index.ts';
import { fetchProblems } from '../src/utils/api.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

function createSeededDb() {
  const db = new DatabaseSync(':memory:');
  const migrationsDir = path.join(repoRoot, 'migrations');
  const migrationFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of migrationFiles) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }

  const outputTypes = ['exact', 'yes_no', 'float', 'float_tol', 'multi', 'multi_valid'];
  const askingStyles = ['Standard', 'Interactive', 'Constructive', 'Query'];

  const insertProblem = db.prepare(`
    INSERT INTO problems (
      id, title, statement, input_format, output_format, constraints,
      samples_json, tags_json, asking_style, output_type,
      time_limit_ms, memory_limit_mb, rating, source_batch, sort_order
    ) VALUES (?, ?, ?, '', '', '', '[]', ?, ?, ?, 2000, 256, ?, 'batch-1', ?)
  `);

  db.exec('BEGIN');
  for (let i = 1; i <= 6220; i++) {
    const id = `FIFO-${String(i).padStart(4, '0')}`;
    const outputType = outputTypes[i % outputTypes.length];
    const askingStyle = askingStyles[i % askingStyles.length];
    const title =
      i === 42
        ? 'Watermelon Partition'
        : i === 100
          ? 'Dynamic Prefix Tree'
          : `Sample Problem ${i}`;
    const tags = i === 100 ? ['Dynamic Programming', 'Trees'] : i === 42 ? ['Math'] : ['Implementation'];
    insertProblem.run(id, title, `Statement for ${id}`, JSON.stringify(tags), askingStyle, outputType, 800 + (i % 20) * 100, i);
  }
  db.exec('COMMIT');

  db.prepare(
    `INSERT INTO user_state (
      user_sub, drafts_json, languages_json, custom_templates_json,
      registered_contests_json, active_contest_json, preferences_json, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'user-123',
    JSON.stringify({ 'FIFO-0001': 'int main() {}' }),
    JSON.stringify({ 'FIFO-0001': 'C++20' }),
    JSON.stringify({ 'C++20': '// tpl' }),
    JSON.stringify(['contest-1']),
    JSON.stringify({ id: 'contest-1', endAt: 1700000000000, virtual: false, strict: true }),
    JSON.stringify({ vimEnabled: true }),
    1700000000000,
  );

  db.prepare(
    `INSERT INTO submissions (
      id, user_sub, problem_id, user_handle, language, verdict, time_ms, memory_mb,
      code, created_at, test_count, failed_test, compiler, mine
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    'sub-1',
    'user-123',
    'FIFO-0001',
    'alice',
    'C++20',
    'Accepted',
    12,
    4.5,
    'int main(){}',
    1700000001000,
    10,
    null,
    'g++ 13',
    1,
  );

  return db;
}

function createD1Mock(db) {
  const metrics = {
    batchCalls: [],
    singleCalls: [],
    reset() {
      this.batchCalls = [];
      this.singleCalls = [];
    },
  };

  function runStatement(sql, args) {
    const stmt = db.prepare(sql);
    const trimmed = sql.trim().toUpperCase();
    if (trimmed.startsWith('SELECT')) {
      return { results: stmt.all(...args), success: true };
    }
    stmt.run(...args);
    return { results: [], success: true };
  }

  const d1 = {
    prepare(sql) {
      let boundArgs = [];
      const prepared = {
        sql,
        get args() {
          return boundArgs;
        },
        bind(...args) {
          boundArgs = args;
          return prepared;
        },
        async all() {
          metrics.singleCalls.push({ method: 'all', sql, args: [...boundArgs] });
          return runStatement(sql, boundArgs);
        },
        async first() {
          metrics.singleCalls.push({ method: 'first', sql, args: [...boundArgs] });
          const res = runStatement(sql, boundArgs);
          return res.results[0] ?? null;
        },
        async run() {
          metrics.singleCalls.push({ method: 'run', sql, args: [...boundArgs] });
          return runStatement(sql, boundArgs);
        },
      };
      return prepared;
    },
    async batch(statements) {
      metrics.batchCalls.push(statements.map((s) => ({ sql: s.sql, args: [...s.args] })));
      return statements.map((s) => runStatement(s.sql, s.args));
    },
  };

  return { d1, metrics };
}

function explain(db, sql, args = []) {
  const rows = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...args);
  return rows.map((r) => r.detail).join(' | ');
}

describe('D1 indexes, batching, ID-prefix fast path, and includeTotal=0', () => {
  const db = createSeededDb();
  const { d1, metrics } = createD1Mock(db);
  const env = {
    DB: d1,
    ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
  };

  it('adds standard B-tree indexes without FTS5 virtual tables or triggers', () => {
    const ftsOrTriggers = db
      .prepare(`SELECT type, name, sql FROM sqlite_master WHERE type = 'trigger' OR sql LIKE '%fts5%'`)
      .all();
    assert.equal(ftsOrTriggers.length, 0);

    const indexes = db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'problems'`)
      .all()
      .map((r) => r.name);
    assert.ok(indexes.includes('idx_problems_output_type_sort'));
    assert.ok(indexes.includes('idx_problems_asking_style_sort'));
    assert.ok(indexes.includes('idx_problems_output_type_asking_style_sort'));
  });

  it('uses B-tree indexes (no SCAN problems) for output_type, asking_style, combined filters, and ID-prefix searches', () => {
    const plans = [
      {
        label: 'output_type exact',
        plan: explain(
          db,
          `SELECT id, title FROM problems WHERE output_type = ?1 ORDER BY sort_order ASC, id ASC LIMIT 50 OFFSET 0`,
          ['exact'],
        ),
        expectedIndex: 'idx_problems_output_type_sort',
      },
      {
        label: 'output_type IN (float, float_tol)',
        plan: explain(
          db,
          `SELECT id, title FROM problems WHERE output_type IN ('float', 'float_tol') ORDER BY sort_order ASC, id ASC LIMIT 50 OFFSET 0`,
        ),
        expectedIndex: 'idx_problems_output_type_sort',
      },
      {
        label: 'asking_style Standard',
        plan: explain(
          db,
          `SELECT id, title FROM problems WHERE asking_style = ?1 ORDER BY sort_order ASC, id ASC LIMIT 50 OFFSET 0`,
          ['Standard'],
        ),
        expectedIndex: 'idx_problems_asking_style_sort',
      },
      {
        label: 'output_type + asking_style',
        plan: explain(
          db,
          `SELECT id, title FROM problems WHERE asking_style = ?1 AND output_type = ?2 ORDER BY sort_order ASC, id ASC LIMIT 50 OFFSET 0`,
          ['Standard', 'exact'],
        ),
        expectedIndex: 'idx_problems_output_type_asking_style_sort',
      },
      {
        label: 'COUNT(*) with output_type',
        plan: explain(db, `SELECT COUNT(*) AS cnt FROM problems WHERE output_type = ?1`, ['exact']),
        expectedIndex: /idx_problems_output_type_(?:asking_style_)?sort/,
      },
      {
        label: 'ID-prefix range lookup',
        plan: explain(
          db,
          `SELECT id, title FROM problems WHERE (id >= ?1 AND id < ?2) ORDER BY sort_order ASC, id ASC LIMIT 7 OFFSET 0`,
          ['FIFO-001', 'FIFO-002'],
        ),
        expectedIndex: 'sqlite_autoindex_problems_1',
      },
    ];

    for (const { label, plan, expectedIndex } of plans) {
      assert.match(plan, /SEARCH problems USING (?:COVERING )?INDEX/, `${label} should use index SEARCH, got: ${plan}`);
      assert.doesNotMatch(plan, /SCAN problems/, `${label} should not SCAN problems, got: ${plan}`);
      if (expectedIndex instanceof RegExp) {
        assert.match(plan, expectedIndex, `${label} should match ${expectedIndex}, got: ${plan}`);
      } else {
        assert.ok(plan.includes(expectedIndex), `${label} should use ${expectedIndex}, got: ${plan}`);
      }
    }
  });

  it('batches COUNT(*) and SELECT into one env.DB.batch() call for GET /api/problems by default', async () => {
    metrics.reset();
    const res = await worker.fetch(new Request('https://fifo.test/api/problems?outputType=exact&page=1&limit=10'), env);
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(metrics.batchCalls.length, 1, 'Expected exactly 1 env.DB.batch() call');
    assert.equal(metrics.batchCalls[0].length, 2, 'Expected COUNT(*) and SELECT in the batch');
    assert.equal(metrics.singleCalls.length, 0, 'Expected 0 unbatched D1 queries');
    assert.equal(body.items.length, 10);
    assert.equal(body.total, Math.floor(6220 / 6));

    // Verify the actual SQL emitted by the worker uses B-tree index
    for (const stmt of metrics.batchCalls[0]) {
      const plan = explain(db, stmt.sql, stmt.args);
      assert.doesNotMatch(plan, /SCAN problems/, `Worker query should not scan problems: ${plan}`);
    }
  });

  it('skips COUNT(*) and runs one single SELECT query when includeTotal=0', async () => {
    metrics.reset();
    const res = await worker.fetch(
      new Request('https://fifo.test/api/problems?outputType=float&limit=7&page=1&includeTotal=0'),
      env,
    );
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(metrics.batchCalls.length, 0, 'Expected 0 batch calls when includeTotal=0');
    assert.equal(metrics.singleCalls.length, 1, 'Expected 1 single SELECT query');
    assert.doesNotMatch(metrics.singleCalls[0].sql, /COUNT\s*\(/i, 'Should not execute COUNT(*)');
    assert.equal(body.total, null);
    assert.equal(body.items.length, 7);
    assert.ok(body.items.every((p) => p.outputType === 'float' || p.outputType === 'float_tol'));
  });

  it('uses index-friendly ID-prefix predicate for FIFO-<digits> queries and preserves LIKE for general text', async () => {
    // Exact ID lookup (lowercase input)
    metrics.reset();
    const exactRes = await worker.fetch(
      new Request('https://fifo.test/api/problems?q=fifo-0001&limit=7&page=1&includeTotal=0'),
      env,
    );
    const exactBody = await exactRes.json();
    assert.equal(metrics.singleCalls.length, 1);
    assert.equal(exactBody.items.length, 1);
    assert.equal(exactBody.items[0].id, 'FIFO-0001');
    const exactPlan = explain(db, metrics.singleCalls[0].sql, metrics.singleCalls[0].args);
    assert.match(exactPlan, /SEARCH problems USING INDEX sqlite_autoindex_problems_1/);

    // Prefix ending in '9' boundary test
    metrics.reset();
    const nineRes = await worker.fetch(
      new Request('https://fifo.test/api/problems?q=FIFO-009&limit=20&page=1&includeTotal=0'),
      env,
    );
    const nineBody = await nineRes.json();
    assert.equal(nineBody.items.length, 10);
    assert.equal(nineBody.items[0].id, 'FIFO-0090');
    assert.equal(nineBody.items[9].id, 'FIFO-0099');

    // General substring search on title and tags_json (case-insensitive)
    metrics.reset();
    const titleRes = await worker.fetch(new Request('https://fifo.test/api/problems?q=watermelon&limit=10&page=1'), env);
    const titleBody = await titleRes.json();
    assert.equal(titleBody.total, 1);
    assert.equal(titleBody.items[0].id, 'FIFO-0042');

    metrics.reset();
    const tagRes = await worker.fetch(new Request('https://fifo.test/api/problems?q=dynamic programming&limit=10&page=1'), env);
    const tagBody = await tagRes.json();
    assert.equal(tagBody.total, 1);
    assert.equal(tagBody.items[0].id, 'FIFO-0100');
  });

  it('batches user_state and submissions in one env.DB.batch() call for GET /api/state', async () => {
    metrics.reset();
    const res = await worker.fetch(
      new Request('https://fifo.test/api/state', { headers: { 'X-User-Id': 'user-123' } }),
      env,
    );
    assert.equal(res.status, 200);
    const body = await res.json();

    assert.equal(metrics.batchCalls.length, 1, 'Expected 1 env.DB.batch() call');
    assert.equal(metrics.batchCalls[0].length, 2, 'Expected 2 statements in batch');
    assert.equal(metrics.singleCalls.length, 0, 'Expected 0 unbatched queries');
    assert.deepEqual(body.state, {
      drafts: { 'FIFO-0001': 'int main() {}' },
      languages: { 'FIFO-0001': 'C++20' },
      customTemplates: { 'C++20': '// tpl' },
      registeredContests: ['contest-1'],
      activeContest: { id: 'contest-1', endAt: 1700000000000, virtual: false, strict: true },
      preferences: { vimEnabled: true },
      updatedAt: 1700000000000,
    });
    assert.equal(body.submissions.length, 1);
    assert.equal(body.submissions[0].id, 'sub-1');
    assert.equal(body.submissions[0].mine, true);

    // Empty user state
    metrics.reset();
    const emptyRes = await worker.fetch(
      new Request('https://fifo.test/api/state', { headers: { 'X-User-Id': 'unknown-user' } }),
      env,
    );
    const emptyBody = await emptyRes.json();
    assert.equal(metrics.batchCalls.length, 1);
    assert.equal(metrics.singleCalls.length, 0);
    assert.deepEqual(emptyBody, { state: null, submissions: [] });
  });

  it('sends includeTotal=0 from fetchProblems when includeTotal is false and omits it by default', async () => {
    const requestedUrls = [];
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      requestedUrls.push(String(input));
      return new Response(JSON.stringify({ items: [], total: 0, page: 1, limit: 7 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    try {
      await fetchProblems({ q: 'FIFO-0001', limit: 7, page: 1, includeTotal: false });
      await fetchProblems({ q: 'graph', outputType: 'exact', limit: 50, page: 1 });
    } finally {
      globalThis.fetch = originalFetch;
    }

    assert.equal(requestedUrls.length, 2);
    assert.match(requestedUrls[0], /includeTotal=0/);
    assert.doesNotMatch(requestedUrls[1], /includeTotal=/);
  });
});
