import mongoose from 'mongoose';

const { ObjectId, Mixed } = mongoose.Schema.Types;
const reference = (ref, required = true) => ({ type: ObjectId, ref, required });
const requiredText = { type: String, required: true };

function projectResource(name, fields, indexes = []) {
  const schema = new mongoose.Schema({
    project: reference('Project'),
    ...fields,
  }, { timestamps: true });
  for (const [fields, options] of indexes) schema.index(fields, options);
  return mongoose.model(name, schema);
}

export const Repository = projectResource('Repository', {
  name: requiredText,
  source: requiredText,
  sourceType: { type: String, enum: ['sample', 'github'] },
  revision: String,
  indexedAt: Date,
  fileCount: { type: Number, default: 0 },
  chunkCount: { type: Number, default: 0 },
  status: { type: String, enum: ['registered', 'indexing', 'indexed', 'failed'], default: 'registered' },
  indexError: String,
  attempt: String,
  startedAt: Date,
  deletedAt: { type: Date, default: null },
  manualServices: { type: [String], default: [] },
  snapshot: { type: Mixed, select: false },
}, [[{ project: 1, source: 1 }, { unique: true }]]);

export const DevelopmentTask = projectResource('DevelopmentTask', {
  author: reference('User'),
  prompt: requiredText,
});

export const ContextRun = projectResource('ContextRun', {
  task: reference('DevelopmentTask', false),
  author: reference('User', false),
  prompt: String,
  repository: reference('Repository', false),
  revision: String,
  selections: [{ _id: false, repository: reference('Repository'), name: String, revision: String }],
  tokenBudget: { type: Number, required: true },
  resultLimit: Number,
  baselineTokens: Number,
  optimizedTokens: Number,
  latencyMs: Number,
  result: { type: Mixed, select: false },
}, [[{ project: 1, createdAt: -1 }]]);

export const ApiContract = projectResource('ApiContract', {
  name: requiredText,
  description: { type: String, default: '' },
  repository: reference('Repository', false),
  service: String,
  demoFixture: Boolean,
  author: reference('User'),
}, [[{ project: 1, createdAt: -1 }]]);

export const ApiContractVersion = projectResource('ApiContractVersion', {
  contract: reference('ApiContract'),
  author: reference('User'),
  label: requiredText,
  openapi: requiredText,
  version: requiredText,
  contentHash: requiredText,
  revision: String,
  identity: requiredText,
  format: { type: String, enum: ['json', 'yaml'], required: true },
  demoFixture: Boolean,
  title: requiredText,
  document: { type: String, required: true, select: false },
}, [[{ project: 1, contract: 1, identity: 1 }, { unique: true }], [{ project: 1, contract: 1, createdAt: -1 }]]);

export const VerificationResult = projectResource('VerificationResult', {
  author: reference('User'),
  repository: reference('Repository', false),
  contract: reference('ApiContract', false),
  contractName: String,
  contextRun: reference('ContextRun', false),
  changeDigest: requiredText,
  ruleSet: String,
  original: Mixed,
  updated: Mixed,
  summary: Mixed,
  requiredSuites: { type: [Mixed], default: [] },
  findings: { type: [Mixed], select: false },
  impact: { type: Mixed, select: false },
  evidence: { type: [Mixed], default: [], select: false },
  reviews: { type: [Mixed], default: [], select: false },
  demoFixture: Boolean,
}, [
  [{ project: 1, createdAt: -1 }],
  // Code0 Activity 3: verification history query
  // ({ project, contract: { $exists: true } } sorted createdAt/-_id, limit 20)
  // scanned documents until it had 20 matches because the sort needed an
  // _id tie-break the old index lacked. A partial compound index over only
  // contract-bearing rows serves filter+sort+limit directly:
  // benchmarked 500 documents examined (SORT stage) -> 20 (LIMIT/IXSCAN).
  [{ project: 1, createdAt: -1, _id: -1 }, {
    partialFilterExpression: { contract: { $exists: true } },
    name: 'project_contract_createdAt_id_history',
  }],
]);

export const Dependency = projectResource('Dependency', {
  repository: reference('Repository'),
  revision: requiredText,
  sourcePath: requiredText,
  target: requiredText,
});

export const ActivityLog = projectResource('ActivityLog', {
  actor: reference('User'),
  action: requiredText,
  resourceId: ObjectId,
  resourceType: String,
  summary: String,
  metadata: Mixed,
}, [
  [{ project: 1, createdAt: -1, _id: -1 }],
  // Code0 Activity 3: type-filtered history (project + action + summary
  // exists, sorted createdAt/-_id) examined 247 documents to return 50 by
  // scanning past non-matching actions; this compound index seeks the
  // project's rows for one action in order: 50 examined for 50 returned.
  // The unfiltered/recent queries keep using the first index above.
  [{ project: 1, action: 1, createdAt: -1, _id: -1 }, { name: 'project_action_createdAt_id_history' }],
]);
