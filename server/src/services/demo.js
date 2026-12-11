import { readFile } from 'node:fs/promises';
import { Project } from '../models/project.js';
import { ApiContract, Repository } from '../models/project-resources.js';
import { ApiError } from '../middleware/errors.js';
import { hash } from '../engines/indexing/filter.js';
import { readSample, samples } from '../engines/indexing/sources.js';
import { projectDetails } from './projects.js';
import { recordActivity } from './activity.js';
import { registerRepository } from './repositories.js';
import { addVersion, attachEvidence, getVerification } from './verification.js';

const demoFixtures = [
  ['original', 'Original · 1.0.0'], ['breaking', 'Breaking · 2.0.0'],
  ['compatible', 'Compatible · 1.1.0'], ['uncertain', 'Uncertain · 1.2.0'],
];

async function ensureSample(project, user, sample) {
  try {
    const repo = await registerRepository(project, { sourceType: 'sample', source: sample.key });
    await recordActivity(project, user, 'repository.registered', repo.id);
    return repo;
  } catch (error) {
    if (error.code !== 'REPOSITORY_EXISTS') throw error;
    return Repository.findOne({ project, deletedAt: null, source: sample.key });
  }
}

export async function initializeDemo(user) {
  const id = hash(`nxttraceiq-demo-v1:${user}`).slice(0, 24);
  let result;
  try {
    result = await Project.findOneAndUpdate({ _id: id, owner: user, demo: true, deletedAt: null }, {
      $setOnInsert: {
        name: 'NxtTraceIQ Sample Workspace', description: 'Synthetic payment API and checkout scenarios for evaluation.',
        owner: user, demo: true, deletedAt: null, members: {}, createdAt: new Date(), updatedAt: new Date(),
      },
    }, { upsert: true, returnDocument: 'after', includeResultMetadata: true, timestamps: false });
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, 'DEMO_REMOVED', 'The sample workspace was previously deleted. Use the example fixtures in a new project.');
    throw error;
  }
  const project = result.value;
  if (!result.lastErrorObject?.updatedExisting) {
    await recordActivity(id, user, 'project.created', id);
  }
  const repositories = await Promise.all(samples.map((sample) => ensureSample(id, user, sample)));
  const payments = repositories[0];
  const contractId = hash(`nxttraceiq-demo-contract:${id}`).slice(0, 24);
  await ApiContract.findOneAndUpdate({ _id: contractId, project: id }, {
    $setOnInsert: {
      author: user, repository: payments.id, name: 'Payment API demonstration',
      description: 'Synthetic OpenAPI fixtures for the walkthrough.', service: '@nxtdemo/payments', demoFixture: true,
    },
  }, { upsert: true });

  const { revision } = await readSample('payments-api');
  for (const [fixture, label] of demoFixtures) {
    const source = await readFile(new URL(`../../../demo-data/verification/payment-${fixture}.json`, import.meta.url), 'utf8');
    try {
      await addVersion(id, user, contractId, { format: 'json', source, label, revision }, { demoFixture: true });
      await recordActivity(id, user, 'contract.uploaded', contractId);
    } catch (error) {
      if (error.code !== 'VERSION_EXISTS') throw error;
    }
  }
  const initialized = await Project.updateOne({ _id: id, owner: user, demoInitializedAt: null }, {
    $set: { demoInitializedAt: new Date() },
  });
  if (initialized.modifiedCount) await recordActivity(id, user, 'demo.initialized', id);
  return { project: await projectDetails(project, user), contractId };
}

export async function submitDemoEvidence(project, id, user, suite) {
  if (!project.demo) throw new ApiError(403, 'DEMO_ONLY', 'Synthetic evidence is only available in the sample workspace.');
  const run = await getVerification(project.id, id);
  if (!run.demoFixture) throw new ApiError(422, 'DEMO_FIXTURE', 'Compare two bundled fixture versions to attach synthetic evidence.');
  const required = run.requiredSuites.find((value) => value.suite === suite);
  if (!required) throw new ApiError(422, 'EVIDENCE_SUITE', 'Choose one of the verification’s required suites.');
  return attachEvidence(project.id, id, user, {
    verificationId: id, changeDigest: run.changeDigest, contractHash: run.updated.contentHash,
    sourceRevision: run.updated.revision, suite, executedAt: new Date().toISOString(),
    counts: { passed: required.cases.length, failed: 0, skipped: 0 },
    cases: required.cases.map((caseId) => ({ id: caseId, outcome: 'passed', message: 'Synthetic demonstration outcome' })),
  }, { provenance: 'demo-fixture' });
}
