import { z } from 'zod';
import { normalizeGitHub, samples } from '../engines/indexing/sources.js';
import { id, projectParams } from './schemas.js';

const label = z.string().trim().min(1).max(100).regex(/^[^\p{C}]+$/u, 'Use printable text.');
const sampleKey = z.enum(samples.map(({ key }) => key));
export const repositoryInput = z.discriminatedUnion('sourceType', [
  z.strictObject({ sourceType: z.literal('sample'), source: sampleKey }),
  z.strictObject({
    sourceType: z.literal('github'),
    source: z.string().trim().max(170).refine(normalizeGitHub, 'Enter an HTTPS github.com owner/repository URL.').transform(normalizeGitHub),
    name: label.optional(),
  }),
]);
export const repositoryUpdate = z.strictObject({ name: label });
export const repositoryParams = projectParams.extend({ repositoryId: id });
export const runParams = projectParams.extend({ runId: id });
export const emptyInput = z.strictObject({});
export const dependenciesInput = z.strictObject({
  services: z.array(z.string().trim().min(1).max(100).regex(/^(?:@[\w.-]+\/)?[\w.-]+$/)).max(20),
});
export const contextInput = z.strictObject({
  prompt: z.string().trim().min(3).max(1200),
  repositoryIds: z.array(id).min(1).max(6).refine((ids) => new Set(ids).size === ids.length, 'Select distinct repositories.'),
  tokenBudget: z.number().int().min(1).max(16000),
  resultLimit: z.number().int().min(1).max(20).default(8),
});
