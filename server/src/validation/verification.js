import { z } from 'zod';
import { maxSpecBytes } from '../engines/verification/specification.js';
import { id, projectParams } from './schemas.js';

const text = (max) => z.string().trim().min(1).max(max);
const service = text(120).regex(/^(?:@[\w.-]+\/)?[\w.-]+$/);
const rev = z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i).transform((value) => value.toLowerCase());
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const suiteName = text(80);
const caseId = text(100);

export const contractParams = projectParams.extend({ contractId: id });
export const versionParams = contractParams.extend({ versionId: id });
export const verificationParams = projectParams.extend({ verificationId: id });
export const contractInput = z.strictObject({
  name: text(120),
  description: z.string().trim().max(500).default(''),
  repositoryId: id.optional(),
  service: service.optional(),
}).refine((value) => value.repositoryId || value.service, 'Choose a repository or enter a service name.');
export const editContractInput = z.strictObject({ name: text(120).optional(), description: z.string().trim().max(500).optional() })
  .refine((value) => Object.keys(value).length > 0, 'Provide at least one editable field.');
export const versionInput = z.strictObject({
  format: z.enum(['json', 'yaml']),
  source: z.string().min(1).refine((value) => Buffer.byteLength(value) <= maxSpecBytes, 'Upload an OpenAPI file no larger than 48 KiB.'),
  label: text(80).optional(),
  revision: rev.optional(),
});
const distinct = (items) => new Set(items).size === items.length;
const suiteInput = z.strictObject({
  suite: suiteName,
  cases: z.array(caseId).min(1).max(20).refine(distinct, 'Required case IDs must be unique.'),
});
export const verificationInput = z.strictObject({
  contractId: id,
  originalVersionId: id,
  updatedVersionId: id,
  contextRunId: id.optional(),
  requiredSuites: z.array(suiteInput).min(1).max(10)
    .refine((suites) => distinct(suites.map(({ suite }) => suite)), 'Required suite names must be unique.'),
}).refine((value) => value.originalVersionId !== value.updatedVersionId, 'Select two distinct contract versions.');
const outcomes = ['passed', 'failed', 'skipped'];
const counts = z.strictObject(Object.fromEntries(outcomes.map((key) => [key, z.number().int().min(0).max(100)])));
export const evidenceInput = z.strictObject({
  verificationId: id,
  changeDigest: digest,
  contractHash: digest,
  sourceRevision: rev.optional(),
  suite: suiteName,
  executedAt: z.iso.datetime({ offset: true }).refine((value) => Date.parse(value) <= Date.now() + 60000, 'Execution timestamp is in the future.'),
  counts,
  cases: z.array(z.strictObject({ id: caseId, outcome: z.enum(outcomes), message: z.string().max(500).optional() })).min(1).max(100),
}).superRefine((value, ctx) => {
  if (!distinct(value.cases.map(({ id }) => id))) ctx.addIssue({ code: 'custom', path: ['cases'], message: 'Case IDs must be unique.' });
  for (const status of outcomes) {
    if (value.counts[status] !== value.cases.filter(({ outcome }) => outcome === status).length) {
      ctx.addIssue({ code: 'custom', path: ['counts', status], message: 'Count does not match the case outcomes.' });
    }
  }
});
