/**
 * Code0 Activity 3 benchmark: explain("executionStats") before/after for the
 * project-scoped activity-history and verification-history queries.
 * Uniquely named disposable database (asserted by name before any write).
 * Baseline uses the ACTUAL current schema indexes; candidates are added
 * alongside on identical seeded data. Returned _id sequences, ordering and
 * counts are asserted identical between baseline and optimized runs.
 * Includes the countDocuments() query used by activity pagination
 * (verified by value, explained via equivalent aggregation pipeline) and a
 * partial-index candidate for verification history.
 * Standalone script — not part of the product test suite.
 * Run: node scripts/bench-activity3.mjs
 */
import { randomBytes } from 'node:crypto';
import mongoose from 'mongoose';

const DB = `nxttraceiq_bench_${randomBytes(8).toString('hex')}`;
await mongoose.connect('mongodb://127.0.0.1:27017', { dbName: DB });
// Hard safety assertions before ANY write/drop:
if (mongoose.connection.name !== DB || DB === 'nxttraceiq' || DB === 'nxttraceiq_test') {
  throw new Error(`Refusing to proceed: connected to "${mongoose.connection.name}", expected "${DB}".`);
}

const oid = () => new mongoose.Types.ObjectId();
const P = [oid(), oid()];
const now = Date.now();
const actions = ['repository.registered', 'index.completed', 'context.completed', 'verification.completed', 'project.created'];
const act = mongoose.connection.collection('activitylogs');
const ver = mongoose.connection.collection('verificationresults');

async function seed() {
  const acts = [], vers = [];
  for (let p = 0; p < 2; p += 1) {
    for (let i = 0; i < 500; i += 1) {
      acts.push({ project: P[p], actor: oid(), action: actions[i % actions.length], summary: 'synthetic event', createdAt: new Date(now - i * 1000), updatedAt: new Date() });
      const withContract = i % 5 !== 0; // 20% without contract — audit-fixture-like pressure
      vers.push({ project: P[p], author: oid(), ...(withContract ? { contract: oid() } : {}), changeDigest: 'x'.repeat(64), summary: {}, createdAt: new Date(now - i * 1000), updatedAt: new Date() });
    }
  }
  await Promise.all([act.insertMany(acts), ver.insertMany(vers)]);
}

// Actual current schema indexes (verified against models/project-resources.js)
const CURRENT = {
  verificationresults: [{ project: 1, createdAt: -1 }],                       // missing _id tiebreak + contract filter
  activitylogs: [{ project: 1, createdAt: -1, _id: -1 }],                     // already aligned with sort
};
const CANDIDATES = {
  verificationresults: [
    ['candidate {project:1,createdAt:-1,_id:-1}', { project: 1, createdAt: -1, _id: -1 }, {}],
    ['partial {project:1,createdAt:-1,_id:-1} partialFilter contract exists', { project: 1, createdAt: -1, _id: -1 }, { partialFilterExpression: { contract: { $exists: true } } }],
  ],
  activitylogs: [
    ['candidate {project:1,action:1,createdAt:-1,_id:-1}', { project: 1, action: 1, createdAt: -1, _id: -1 }, {}],
  ],
};

const QUERIES = {
  verificationHistory: {
    coll: ver, kind: 'find', filter: { project: P[0], contract: { $exists: true } },
    sort: { createdAt: -1, _id: -1 }, limit: 20, skip: 0,
  },
  activityFilteredPage: {
    coll: act, kind: 'find', filter: { project: P[0], summary: { $exists: true }, action: 'index.completed' },
    sort: { createdAt: -1, _id: -1 }, limit: 50, skip: 0,
  },
  activityFilteredCount: {
    coll: act, kind: 'count', filter: { project: P[0], summary: { $exists: true }, action: 'index.completed' },
  },
  activityRecentPage: {
    coll: act, kind: 'find', filter: { project: P[0], summary: { $exists: true } },
    sort: { createdAt: -1, _id: -1 }, limit: 50, skip: 0,
  },
};

function stages(spec, acc = []) {
  if (!spec || typeof spec !== 'object') return acc;
  if (spec.stage) acc.push(spec.stage);
  for (const v of Object.values(spec)) if (v && typeof v === 'object') stages(v, acc);
  return acc;
}
async function runOnce(q) {
  if (q.kind === 'count') {
    // Real countDocuments() result, verified by value:
    const count = await q.coll.countDocuments(q.filter);
    // Explain via equivalent aggregation pipeline (countDocuments has no explain).
    // Aggregation explain nests stats under stages[].$cursor.executionStats,
    // while find explain puts them at the top level — handle both shapes:
    const agg = await q.coll.aggregate([{ $match: q.filter }, { $count: 'n' }]).explain('executionStats');
    const stats = agg.executionStats
      ?? agg.stages?.find((s) => s.$cursor?.executionStats)?.$cursor.executionStats
      ?? agg.stages?.[0]?.$cursor?.executionStats;
    if (!stats) throw new Error(`Unexpected aggregation explain shape: ${Object.keys(agg).join(', ')}`);
    return { stages: stages(stats.executionStages), docs: stats.totalDocsExamined, keys: stats.totalKeysExamined, ids: null, returned: count };
  }
  const docs = await q.coll.find(q.filter).sort(q.sort).skip(q.skip).limit(q.limit).toArray();
  const out = await q.coll.find(q.filter).sort(q.sort).skip(q.skip).limit(q.limit).explain('executionStats');
  const ws = out.executionStats.executionStages;
  return { stages: stages(ws), docs: out.executionStats.totalDocsExamined, keys: out.executionStats.totalKeysExamined, ids: docs.map((d) => d._id.toString()), returned: out.executionStats.nReturned };
}
async function setIndexes(collName, specs) {
  const coll = mongoose.connection.collection(collName);
  const existing = await coll.indexes();
  for (const i of existing) if (i.name !== '_id_') await coll.dropIndex(i.name);
  for (const [keys, opts] of specs) await coll.createIndex(keys, opts);
}
const fmt = (r) => `stages=[${r.stages.join(', ')}] docsExamined=${r.docs} keysExamined=${r.keys} returned=${r.returned}`;

try {
  await seed();
  const baseline = {};
  console.log(`DB ${DB} — 500 docs/project/collection × 2 projects (verified name)\n`);

  console.log('== BASELINE (actual schema indexes) ==');
  await setIndexes('verificationresults', CURRENT.verificationresults.map((k) => [k, {}]));
  await setIndexes('activitylogs', CURRENT.activitylogs.map((k) => [k, {}]));
  for (const [name, q] of Object.entries(QUERIES)) {
    const r = await runOnce(q);
    baseline[name] = r;
    console.log(`${name}: ${fmt(r)}`);
  }

  for (const collName of Object.keys(CANDIDATES)) {
    for (const [label, keys, opts] of CANDIDATES[collName]) {
      await setIndexes(collName, [...CURRENT[collName].map((k) => [k, {}]), [keys, opts]]);
      console.log(`\n== ${collName}: BASELINE + ${label} ==`);
      for (const [name, q] of Object.entries(QUERIES)) {
        if (q.coll.collectionName !== collName) continue;
        const r = await runOnce(q);
        const idsSame = baseline[name].ids === null || JSON.stringify(r.ids) === JSON.stringify(baseline[name].ids);
        const countSame = r.returned === baseline[name].returned;
        if (!idsSame || !countSame) {
          throw new Error(`RESULT MISMATCH for ${name} with ${label}: idsIdentical=${idsSame} countIdentical=${countSame} (baseline returned=${baseline[name].returned}, candidate returned=${r.returned})`);
        }
        console.log(`${name}: ${fmt(r)}  idsIdentical=true countIdentical=true`);
      }
    }
  }
  console.log('\nAll returned ID sequences, ordering and counts identical between baseline and candidates.');
} finally {
  // Drop ONLY the uniquely generated database (name re-asserted).
  if (mongoose.connection.name === DB && DB !== 'nxttraceiq' && DB !== 'nxttraceiq_test') {
    await mongoose.connection.dropDatabase();
    console.log(`DROPPED ${DB}`);
  } else {
    console.log('DROP SKIPPED (name assertion failed)');
  }
  await mongoose.disconnect();
}
