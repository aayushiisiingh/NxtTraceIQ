import { recordActivity } from '../services/activity.js';
import * as service from '../services/verification.js';

export async function contracts(_req, res) {
  res.json({ contracts: (await service.listContracts(res.locals.project.id)).map(service.contractView) });
}

export async function registerContract(_req, res) {
  const { project, user, body } = res.locals;
  res.status(201).json({ contract: service.contractView(await service.createContract(project.id, user.id, body)) });
}

export async function contract(_req, res) {
  const { project, params } = res.locals;
  res.json({ contract: service.contractView(await service.getContract(project.id, params.contractId)) });
}

export async function editContract(_req, res) {
  const { project, params, body } = res.locals;
  res.json({ contract: service.contractView(await service.editContract(project.id, params.contractId, body)) });
}

export async function versions(_req, res) {
  const { project, params } = res.locals;
  res.json({ versions: (await service.listVersions(project.id, params.contractId)).map(service.versionView) });
}

export async function registerVersion(_req, res) {
  const { project, params, user, body } = res.locals;
  const version = await service.addVersion(project.id, user.id, params.contractId, body);
  await recordActivity(project.id, user.id, 'contract.uploaded', params.contractId);
  res.status(201).json({ version: service.versionView(version) });
}

export async function version(_req, res) {
  const { project, params } = res.locals;
  const item = await service.getVersion(project.id, params.contractId, params.versionId);
  res.json({ version: { ...service.versionView(item), document: JSON.parse(item.document) } });
}

export async function create(_req, res) {
  const { project, user, body } = res.locals;
  const run = await service.createVerification(project.id, user.id, body);
  const verification = service.verificationView(run);
  await recordActivity(project.id, user.id, 'verification.completed', run.id, { ...run.summary, status: verification.readiness.status });
  res.status(201).json({ verification });
}

export async function history(_req, res) {
  res.json({ verifications: (await service.listVerifications(res.locals.project.id)).map(service.verificationSummary) });
}

async function read(_req, res, key) {
  const { project, params } = res.locals;
  const run = service.verificationView(await service.getVerification(project.id, params.verificationId));
  res.json(key ? { [key]: run[key] } : { verification: run });
}

export const detail = (req, res) => read(req, res);
export const impact = (req, res) => read(req, res, 'impact');
export const evidence = (req, res) => read(req, res, 'evidence');
export const readiness = (req, res) => read(req, res, 'readiness');

export async function submitEvidence(_req, res) {
  const { project, params, user, body } = res.locals;
  const run = await service.attachEvidence(project.id, params.verificationId, user.id, body);
  res.status(201).json({ verification: service.verificationView(run) });
}
