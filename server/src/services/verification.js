import { randomUUID } from 'node:crypto';
import { ApiError } from '../middleware/errors.js';
import { ApiContract, ApiContractVersion, ContextRun, Repository, VerificationResult } from '../models/project-resources.js';
import { hash } from '../engines/indexing/filter.js';
import { buildGraph } from '../engines/indexing/graph.js';
import { parseSpecification, canonical } from '../engines/verification/specification.js';
import { compatibilityRuleset } from '../engines/verification/rules.js';
import { compareContracts } from '../engines/verification/compatibility.js';
import { assessImpact } from '../engines/verification/impact.js';
import { bindingStatus, evaluateReadiness } from '../engines/verification/readiness.js';
import { recordActivity } from './activity.js';
import { graphRepositories } from './repositories.js';

const absent = (resource) => new ApiError(404, 'VERIFICATION_RESOURCE_NOT_FOUND', `${resource} was not found in this project.`);

export function contractView(contract) {
  return {
    id: contract.id, name: contract.name, description: contract.description,
    repositoryId: contract.repository?.toString(), demoFixture: Boolean(contract.demoFixture), service: contract.service, createdAt: contract.createdAt,
  };
}

export function versionView(version) {
  return {
    id: version.id, label: version.label, title: version.title, version: version.version, openapi: version.openapi,
    contentHash: version.contentHash, revision: version.revision, format: version.format, createdAt: version.createdAt,
  };
}

export function verificationSummary(run) {
  return {
    id: run.id, contractId: run.contract.toString(), contractName: run.contractName,
    contextRunId: run.contextRun?.toString(), repositoryId: run.repository?.toString(),
    demoFixture: Boolean(run.demoFixture), changeDigest: run.changeDigest, ruleSet: run.ruleSet, original: run.original, updated: run.updated, summary: run.summary, createdAt: run.createdAt,
  };
}

export function verificationView(run) {
  const now = Date.now();
  return {
    ...verificationSummary(run), findings: run.findings, impact: run.impact, requiredSuites: run.requiredSuites,
    readiness: evaluateReadiness(run, run.evidence, now),
    evidence: run.evidence.map((report) => ({ ...report, binding: bindingStatus(run, report, now) })),
  };
}

export async function createContract(project, author, { name, description, repositoryId, service }) {
  if (repositoryId && !await Repository.exists({ project, deletedAt: null, _id: repositoryId })) throw absent('Repository');
  return ApiContract.create({ project, author, name, description, service, repository: repositoryId });
}

export function listContracts(project) {
  return ApiContract.find({ project }).sort({ createdAt: -1, _id: -1 }).limit(100);
}

export async function getContract(project, id) {
  const item = await ApiContract.findOne({ project, _id: id });
  if (!item) throw absent('API contract');
  return item;
}

export async function editContract(project, id, input) {
  const item = await ApiContract.findOneAndUpdate({ project, _id: id }, { $set: input }, { returnDocument: 'after' });
  if (!item) throw absent('API contract');
  return item;
}

export async function listVersions(project, contractId) {
  await getContract(project, contractId);
  return ApiContractVersion.find({ project, contract: contractId }).sort({ createdAt: -1, _id: -1 }).limit(100);
}

export async function getVersion(project, contract, id) {
  const item = await ApiContractVersion.findOne({ project, contract, _id: id }).select('+document');
  if (!item) throw absent('Contract version');
  return item;
}

export async function addVersion(project, author, contractId, input, { demoFixture = false } = {}) {
  const contract = await getContract(project, contractId);
  let revision = input.revision;
  if (contract.repository && !revision) {
    const repo = await Repository.findOne({ _id: contract.repository, project, deletedAt: null });
    revision = repo?.revision;
    if (!revision) {
      throw new ApiError(422, 'REVISION_REQUIRED', 'Index the associated repository or supply the source revision for this contract version.');
    }
  }
  const spec = await parseSpecification(input.source, input.format);
  const identity = `${spec.contentHash}:${revision ?? ''}`;
  await ApiContractVersion.init();
  try {
    return await ApiContractVersion.create({
      project, contract: contractId, author, identity, revision, demoFixture, format: input.format,
      document: canonical(spec.document), label: input.label ?? spec.version, title: spec.document.info.title,
      version: spec.version, contentHash: spec.contentHash, openapi: spec.openapi,
    });
  } catch (error) {
    if (error?.code === 11000) throw new ApiError(409, 'VERSION_EXISTS', 'This contract content and revision are already registered. Select the existing version.');
    throw error;
  }
}

export async function createVerification(project, author, input) {
  const contract = await getContract(project, input.contractId);
  const [original, updated, context, repositories] = await Promise.all([
    getVersion(project, input.contractId, input.originalVersionId),
    getVersion(project, input.contractId, input.updatedVersionId),
    input.contextRunId ? ContextRun.findOne({ project, _id: input.contextRunId, prompt: { $exists: true } }).select('selections') : null,
    graphRepositories(project).limit(31),
  ]);
  if (input.contextRunId && !context) throw absent('Context run');
  if (context && contract.repository && !context.selections.some(({ repository }) => repository.equals(contract.repository))) {
    throw new ApiError(422, 'CONTEXT_REPOSITORY', 'Select a context run that included the associated repository.');
  }
  const findings = compareContracts(JSON.parse(original.document), JSON.parse(updated.document));
  const impact = assessImpact(buildGraph(repositories.slice(0, 30)), {
    repositoryId: contract.repository?.toString(), service: contract.service, name: contract.name,
  });
  impact.incomplete = repositories.length > 30 ||
    Boolean(contract.repository && !repositories.some((repository) => repository._id.equals(contract.repository) && repository.revision));
  impact.revisions = repositories.slice(0, 30).map((repository) => ({
    repositoryId: repository.id, name: repository.name, revision: repository.revision,
  }));
  const changeDigest = hash(JSON.stringify([project, contract.id, original.id, original.contentHash, original.revision,
    updated.id, updated.contentHash, updated.revision]));
  const summary = Object.fromEntries(['breaking', 'compatible', 'uncertain', 'informational'].map((kind) => [
    kind, findings.filter(({ classification }) => classification === kind).length,
  ]));
  return VerificationResult.create({
    project, author, contract: contract.id, contractName: contract.name, repository: contract.repository,
    contextRun: input.contextRunId, demoFixture: Boolean(contract.demoFixture && original.demoFixture && updated.demoFixture),
    changeDigest, ruleSet: compatibilityRuleset, summary, findings, impact, requiredSuites: input.requiredSuites,
    original: versionView(original), updated: versionView(updated),
  });
}

export function listVerifications(project) {
  return VerificationResult.find({ project, contract: { $exists: true } }).sort({ createdAt: -1, _id: -1 }).limit(20);
}

export async function getVerification(project, id) {
  const run = await VerificationResult.findOne({ project, _id: id, contract: { $exists: true } })
    .select('+findings +impact +evidence');
  if (!run) throw absent('Verification');
  return run;
}

export async function attachEvidence(project, id, author, input, { provenance = 'uploaded-report' } = {}) {
  if (id !== input.verificationId) {
    throw new ApiError(400, 'EVIDENCE_VERIFICATION', 'The report identifies a different verification.');
  }
  const run = await getVerification(project, id);
  if (!run.requiredSuites.some(({ suite }) => suite === input.suite)) {
    throw new ApiError(422, 'EVIDENCE_SUITE', 'The report must identify a suite configured for this verification.');
  }
  const report = { ...input, id: randomUUID(), submittedBy: author, createdAt: new Date(), provenance };
  const updated = await VerificationResult.findOneAndUpdate(
    { project, _id: id, $expr: { $lt: [{ $size: { $ifNull: ['$evidence', []] } }, 40] } },
    { $push: { evidence: report } },
    { returnDocument: 'after' },
  ).select('+findings +impact +evidence');
  if (!updated) throw new ApiError(409, 'EVIDENCE_LIMIT', 'This verification already has 40 reports. Create a new run to attach more evidence.');
  await recordActivity(project, author, 'evidence.submitted', id, { provenance });
  // Use the state immediately before this atomic append, including any concurrent earlier report.
  const now = Date.now();
  const previous = evaluateReadiness(updated, updated.evidence.filter(({ id }) => id !== report.id), now).status;
  const status = evaluateReadiness(updated, updated.evidence, now).status;
  if (previous !== status) await recordActivity(project, author, 'readiness.changed', id, { previousStatus: previous, status });
  return updated;
}
