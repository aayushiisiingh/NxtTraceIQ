import SwaggerParser from '@apidevtools/swagger-parser';
import { parseDocument } from 'yaml';
import { ApiError } from '../../middleware/errors.js';
import { hash } from '../indexing/filter.js';

export const httpMethods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
export const maxSpecBytes = 48 * 1024;
const invalid = (message, code = 'INVALID_SPECIFICATION') => new ApiError(422, code, message);

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function localTarget(document, pointer) {
  if (typeof pointer !== 'string' || !pointer.startsWith('#/')) return undefined;
  try {
    let value = document;
    for (const token of decodeURIComponent(pointer.slice(2)).split('/')) {
      if (/~(?![01])/.test(token)) return undefined;
      const key = token.replace(/~1/g, '/').replace(/~0/g, '~');
      if (!value || typeof value !== 'object' || !Object.hasOwn(value, key)) return undefined;
      value = value[key];
    }
    return value;
  } catch {
    return undefined;
  }
}

export function dereference(document, value) {
  const seen = new Set();
  while (value && Object.hasOwn(value, '$ref')) {
    if (seen.has(value.$ref)) return null;
    seen.add(value.$ref);
    value = localTarget(document, value.$ref);
  }
  return value;
}

function inspect(document) {
  const stack = [{ value: document, depth: 0 }];
  const refs = [];
  let count = 0;
  while (stack.length) {
    const { value, depth } = stack.pop();
    count += 1;
    if (count > 4000 || depth > 36) throw invalid('The OpenAPI document exceeds the structure or nesting limit.', 'SPEC_LIMIT');
    if (typeof value === 'number' && !Number.isFinite(value)) throw invalid('Numbers in the contract must be finite.');
    if (!value || typeof value !== 'object') continue;
    for (const [key, item] of Object.entries(value)) {
      if (['__proto__', 'constructor', 'prototype'].includes(key) || /\p{Cc}/u.test(key)) throw invalid('The contract contains a disallowed property name.');
      if (key === '$ref') refs.push(item);
      stack.push({ value: item, depth: depth + 1 });
    }
  }
  if (refs.length > 100) throw invalid('The contract exceeds the limit of 100 references.', 'SPEC_LIMIT');
  for (const pointer of refs) {
    if (typeof pointer !== 'string' || !pointer.startsWith('#/')) {
      throw invalid('Only in-document JSON Pointer references are supported. Remove external or file references.', 'EXTERNAL_REFERENCE');
    }
    const target = localTarget(document, pointer);
    if (!target || typeof target !== 'object' || Array.isArray(target)) {
      throw invalid('An in-document reference points to a missing or unsupported object.', 'INVALID_REFERENCE');
    }
    if (!dereference(document, { $ref: pointer })) {
      throw invalid('A reference chain loops without reaching a definition.', 'INVALID_REFERENCE');
    }
  }
}

function checkExpansion(document) {
  let work = 0;
  const ancestors = new Set();
  function walk(value, depth) {
    work += 1;
    if (work > 18000 || depth > 80) throw invalid('Local references expand beyond the validation limit.', 'SPEC_LIMIT');
    if (!value || typeof value !== 'object' || ancestors.has(value)) return;
    ancestors.add(value);
    if (Object.hasOwn(value, '$ref')) walk(localTarget(document, value.$ref), depth + 1);
    for (const child of Object.values(value)) walk(child, depth + 1);
    ancestors.delete(value);
  }
  walk(document, 0);
}

export async function parseSpecification(source, format) {
  if (typeof source !== 'string' || Buffer.byteLength(source) > maxSpecBytes) {
    throw invalid('Use an OpenAPI document no larger than 48 KiB.', 'SPEC_LIMIT');
  }
  let document;
  try {
    if (format === 'json') {
      document = JSON.parse(source);
    } else {
      const yaml = parseDocument(source, { strict: true, uniqueKeys: true, schema: 'core' });
      if (yaml.errors.length || yaml.warnings.length) throw new Error('Invalid YAML');
      document = yaml.toJS({ maxAliasCount: 0 });
    }
  } catch {
    throw invalid(`Malformed ${format.toUpperCase()} or unsupported YAML alias.`);
  }
  if (!document || typeof document !== 'object' || typeof document.openapi !== 'string' || !/^3\.0\.\d+$/.test(document.openapi)) {
    throw invalid('Only OpenAPI 3.0 documents are supported.', 'UNSUPPORTED_OPENAPI');
  }
  if (typeof document.info?.title !== 'string' || !document.info.title.trim() || document.info.title.length > 160 ||
      typeof document.info?.version !== 'string' || !document.info.version.trim() || document.info.version.length > 80) {
    throw invalid('Provide an API title up to 160 characters and a version up to 80 characters.');
  }
  inspect(document);
  checkExpansion(document);
  try {
    await SwaggerParser.validate(structuredClone(document), {
      resolve: { external: false, file: false, http: false },
      dereference: { circular: 'ignore' },
    });
  } catch {
    throw invalid('The document does not satisfy the OpenAPI 3.0 schema. Check paths, operations and schema definitions.');
  }
  const requirements = [document.security, ...Object.entries(document.paths)
    .filter(([path]) => path.startsWith('/'))
    .flatMap(([, item]) => {
      const path = dereference(document, item);
      return httpMethods.map((method) => path?.[method]?.security);
    })];
  const schemes = document.components?.securitySchemes ?? {};
  if (requirements.some((group) => group?.some((entry) => Object.keys(entry).some((name) => !Object.hasOwn(schemes, name))))) {
    throw invalid('Each security requirement must name a declared security scheme.', 'INVALID_SECURITY_REQUIREMENT');
  }
  return { document, contentHash: hash(canonical(document)), openapi: document.openapi, version: document.info.version };
}
