import { hash } from '../indexing/filter.js';
import { canonical, dereference, httpMethods as methods } from './specification.js';
import { rules } from './rules.js';

const docKeys = new Set(['description', 'summary', 'title', 'example', 'examples', 'externalDocs', 'deprecated']);
const same = (a, b) => canonical(a) === canonical(b);
const sorted = (obj) => Object.keys(obj ?? {}).sort();
const keys = (a, b) => [...new Set([...sorted(a), ...sorted(b)])].sort();
const escape = (name) => name.replace(/~/g, '~0').replace(/\//g, '~1');
const omit = (obj, fields) => Object.fromEntries(Object.entries(obj ?? {}).filter(([key]) => !fields.has(key)));
const ignored = (...fields) => new Set([...docKeys, ...fields]);
const bound = (value) => {
  if (value === undefined) return null;
  const json = canonical(value);
  return json.length > 1500 ? `${json.slice(0, 1500)}…` : value;
};

function documentingOnly(before, after, map = false) {
  if (same(before, after)) return true;
  if (!before || !after || typeof before !== 'object' || typeof after !== 'object' || Array.isArray(before) !== Array.isArray(after)) return false;
  if (Array.isArray(before)) return before.length === after.length && before.every((value, index) => documentingOnly(value, after[index]));
  const mapFields = new Set(['properties', 'schemas', 'parameters', 'securitySchemes', 'responses', 'headers', 'paths', 'content']);
  return keys(before, after).every((key) => (!map && (docKeys.has(key) || key === 'info')) ||
    documentingOnly(before[key], after[key], mapFields.has(key) && !Array.isArray(before[key])));
}

export function compareContracts(before, after) {
  const findings = [];
  const oldSchemaDefinitions = before.components?.schemas;
  const definitionsChanged = !same(oldSchemaDefinitions, after.components?.schemas);
  let exceeded = false;
  let work = 0;

  function report(rule, path, method, location, previous, updated) {
    if (findings.length >= 240) {
      exceeded = true;
      return;
    }
    const [classification, severity, explanation, remediation] = rules[rule];
    const id = hash(JSON.stringify([rule, path, method, location])).slice(0, 20);
    findings.push({ id, rule, classification, severity, path, method, location, previous: bound(previous), updated: bound(updated), explanation, remediation });
  }

  function schemas(previous, updated, position, at, depth = 0, visited = []) {
    const { path, method, location } = at;
    const emit = (rule, suffix, oldValue, newValue) => report(rule, path, method, `${location}${suffix}`, oldValue, newValue);
    work += 1;
    if (depth > 20 || work > 6000) {
      exceeded = true;
      return;
    }
    const a = dereference(before, previous);
    const b = dereference(after, updated);
    if (!a || !b) {
      if (previous || updated) emit('NEEDS_ANALYSIS', '', previous, updated);
      return;
    }
    if (visited.some(([left, right]) => left === a && right === b)) return;
    const chain = [...visited, [a, b]];
    const request = position === 'request';
    const opaque = ['oneOf', 'anyOf', 'allOf', 'not', 'discriminator'];
    if (opaque.some((key) => Object.hasOwn(a, key) || Object.hasOwn(b, key))) {
      if (!documentingOnly(a, b) || (definitionsChanged && (canonical(a).includes('"$ref"') || canonical(b).includes('"$ref"')))) {
        emit('NEEDS_ANALYSIS', '/composition', a, b);
      }
      return;
    }

    if (a.type !== b.type) {
      const compatible = (request && a.type === 'integer' && b.type === 'number') ||
        (!request && a.type === 'number' && b.type === 'integer');
      const typeRule = !a.type || !b.type ? 'NEEDS_ANALYSIS' : compatible
        ? 'TYPE_COMPATIBLE' : request ? 'REQUEST_TYPE_CHANGED' : 'RESPONSE_TYPE_CHANGED';
      emit(typeRule, '/type', a.type, b.type);
      // A switch to a different shape has already been classified.
      if (!compatible) return;
    }
    if (Boolean(a.nullable) !== Boolean(b.nullable)) {
      const breaking = request ? a.nullable : b.nullable;
      emit(breaking ? (request ? 'REQUEST_TYPE_CHANGED' : 'RESPONSE_TYPE_CHANGED') : 'TYPE_COMPATIBLE',
        '/nullable', Boolean(a.nullable), Boolean(b.nullable));
    }
    const signature = (values) => values?.map(canonical).sort();
    const oldEnum = signature(a.enum);
    const newEnum = signature(b.enum);
    if (!same(oldEnum, newEnum)) {
      const narrowed = Boolean(newEnum && (!oldEnum || oldEnum.some((value) => !newEnum.includes(value))));
      const widened = Boolean(oldEnum && (!newEnum || newEnum.some((value) => !oldEnum.includes(value))));
      const enumRule = request && narrowed ? 'REQUEST_ENUM_NARROWED' : !request && widened ? 'RESPONSE_ENUM_WIDENED' : 'ENUM_COMPATIBLE';
      emit(enumRule, '/enum', a.enum, b.enum);
    }

    const propertyAllowed = (schema) => position === 'request' ? !schema?.readOnly : !schema?.writeOnly;
    const aProps = a.properties ?? {};
    const bProps = b.properties ?? {};
    const aRequired = new Set(a.required ?? []);
    const bRequired = new Set(b.required ?? []);
    const propertyNames = [...new Set([...keys(aProps, bProps), ...aRequired, ...bRequired])].sort();
    for (const key of propertyNames) {
      const name = `/properties/${escape(key)}`;
      const left = aProps[key];
      const right = bProps[key];
      const visibleBefore = Boolean(left && propertyAllowed(dereference(before, left)));
      const visibleAfter = Boolean(right && propertyAllowed(dereference(after, right)));
      const requiredBefore = aRequired.has(key) && (!left || visibleBefore);
      const requiredAfter = bRequired.has(key) && (!right || visibleAfter);
      if (request && requiredAfter && !requiredBefore) {
        emit('REQUEST_PROPERTY_REQUIRED', name, visibleBefore ? { required: false, schema: left } : null,
          right ? { required: true, schema: right } : { required: true });
      }
      if (request && visibleBefore && !visibleAfter) {
        if (b.additionalProperties === false) emit('REQUEST_PROPERTY_REMOVED', name, left, right);
        else if (b.additionalProperties && typeof b.additionalProperties === 'object') emit('NEEDS_ANALYSIS', name, left, b.additionalProperties);
        else emit('REQUEST_PROPERTY_COMPATIBLE', name, left, null);
      }
      if (request && !visibleBefore && visibleAfter && !requiredAfter) {
        const rule = a.additionalProperties === false ? 'REQUEST_PROPERTY_COMPATIBLE' : 'NEEDS_ANALYSIS';
        emit(rule, name, left, right);
      }
      if (!request && requiredBefore && !requiredAfter) {
        const previousShape = left ? { required: true, schema: left } : { required: true };
        emit('RESPONSE_PROPERTY_LOST', name, previousShape, visibleAfter ? { required: false, schema: right } : null);
      } else if (!request && !visibleBefore && visibleAfter) {
        const rule = a.additionalProperties === false ? 'RESPONSE_PROPERTY_CLOSED'
          : a.additionalProperties && typeof a.additionalProperties === 'object' ? 'NEEDS_ANALYSIS' : 'RESPONSE_PROPERTY_ADDED';
        emit(rule, name, left, right);
      } else if (!request && visibleBefore && !visibleAfter && !requiredBefore) {
        // Removing a typed property from an open schema allows untyped output under the same name.
        emit(right || b.additionalProperties === false ? 'RESPONSE_OPTIONAL_PROPERTY_REMOVED' : 'NEEDS_ANALYSIS', name, left, right);
      }
      if (visibleBefore && visibleAfter) schemas(left, right, position, { ...at, location: location + name }, depth + 1, chain);
    }
    if (a.items || b.items) schemas(a.items, b.items, position, { ...at, location: location + '/items' }, depth + 1, chain);
    const oldAdditional = a.additionalProperties ?? true;
    const newAdditional = b.additionalProperties ?? true;
    if (typeof oldAdditional === 'object' && typeof newAdditional === 'object') {
      schemas(oldAdditional, newAdditional, position, { ...at, location: location + '/additionalProperties' }, depth + 1, chain);
    } else if (!same(oldAdditional, newAdditional)) {
      const rule = request && oldAdditional === true && newAdditional === false ? 'REQUEST_OBJECT_CLOSED' : 'NEEDS_ANALYSIS';
      emit(rule, '/additionalProperties', oldAdditional, newAdditional);
    }
    const skip = ignored('type', 'nullable', 'enum', 'properties', 'required', 'items', 'additionalProperties', 'readOnly', 'writeOnly');
    const left = omit(a, skip);
    const right = omit(b, skip);
    if (!same(left, right)) emit('NEEDS_ANALYSIS', '/constraints', left, right);
  }

  function content(a, b, path, method, location, position) {
    for (const type of keys(a, b)) {
      const where = `${location}/content/${escape(type)}`;
      if (!a?.[type] || !b?.[type]) report('NEEDS_ANALYSIS', path, method, where, a?.[type], b?.[type]);
      else {
        schemas(a[type].schema, b[type].schema, position, { path, method, location: where + '/schema' });
        const other = ignored('schema');
        if (!documentingOnly(omit(a[type], other), omit(b[type], other))) {
          report('NEEDS_ANALYSIS', path, method, where + '/options', omit(a[type], other), omit(b[type], other));
        }
      }
    }
  }

  function compareResponseHeaders(previous, updated, path, method, location) {
    for (const name of keys(previous, updated)) {
      const where = `${location}/headers/${escape(name)}`;
      const left = previous?.[name];
      const right = updated?.[name];
      const a = dereference(before, left);
      const b = dereference(after, right);
      if (!a || !b) {
        report('NEEDS_ANALYSIS', path, method, where, left, right);
        continue;
      }
      schemas(a.schema, b.schema, 'response', { path, method, location: where + '/schema' });
      content(a.content, b.content, path, method, where, 'response');
      const excluded = ignored('schema', 'content');
      if (!same(omit(a, excluded), omit(b, excluded))) {
        report('NEEDS_ANALYSIS', path, method, where + '/options', omit(a, excluded), omit(b, excluded));
      }
    }
  }

  function parameters(doc, entry, operation) {
    const result = new Map();
    for (const item of [...(entry.parameters ?? []), ...(operation.parameters ?? [])]) {
      const parameter = dereference(doc, item);
      if (parameter) result.set(`${parameter.in}:${parameter.name}`, parameter);
    }
    return result;
  }

  function compareParameters(left, right, path, method) {
    for (const key of [...new Set([...left.keys(), ...right.keys()])].sort()) {
      const a = left.get(key);
      const b = right.get(key);
      const location = `/parameters/${escape(key)}`;
      if (!b) report('NEEDS_ANALYSIS', path, method, location, a, b);
      else if (!a || (!a.required && b.required)) {
        if (b.required) report('PARAMETER_REQUIRED', path, method, location, a, b);
        else report('PARAMETER_OPTIONAL_ADDED', path, method, location, a, b);
      }
      if (a && b) {
        schemas(a.schema, b.schema, 'request', { path, method, location: location + '/schema' });
        content(a.content, b.content, path, method, location, 'request');
        const skip = ignored('schema', 'content', 'required', 'name', 'in');
        if (!same(omit(a, skip), omit(b, skip))) report('NEEDS_ANALYSIS', path, method, location + '/serialization', omit(a, skip), omit(b, skip));
        if (a.required && !b.required) report('PARAMETER_RELAXED', path, method, location + '/required', true, false);
      }
    }
  }

  function security(a, b, path, method) {
    const normalize = (value) => (value?.length ? value : [{}]).map((alternative) => Object.fromEntries(
      sorted(alternative).map((key) => [key, [...alternative[key]].sort()]),
    )).sort((left, right) => canonical(left).localeCompare(canonical(right), 'en'));
    const prior = normalize(a ?? before.security);
    const next = normalize(b ?? after.security);
    const names = new Set([...prior, ...next].flatMap(sorted));
    for (const name of [...names].sort()) {
      const oldScheme = before.components?.securitySchemes?.[name];
      const newScheme = after.components?.securitySchemes?.[name];
      const unresolved = (prior.some((entry) => Object.hasOwn(entry, name)) && !oldScheme) ||
        (next.some((entry) => Object.hasOwn(entry, name)) && !newScheme);
      if (unresolved || (oldScheme && newScheme && !documentingOnly(dereference(before, oldScheme), dereference(after, newScheme)))) {
        report('NEEDS_ANALYSIS', path, method, `/securitySchemes/${escape(name)}`, oldScheme, newScheme);
      }
    }
    if (same(prior, next)) return;
    const covered = prior.every((alternative) => next.some((candidate) =>
      Object.entries(candidate).every(([name, scopes]) =>
        Object.hasOwn(alternative, name) && scopes.every((scope) => alternative[name].includes(scope)),
      ),
    ));
    report(covered ? 'AUTH_RELAXED' : 'AUTH_TIGHTENED', path, method, '/security', prior, next);
  }

  function operation(a, b, oldPath, newPath, path, method) {
    compareParameters(parameters(before, oldPath, a), parameters(after, newPath, b), path, method);
    const oldBody = dereference(before, a.requestBody);
    const newBody = dereference(after, b.requestBody);
    if (!oldBody?.required && newBody?.required) report('REQUEST_BODY_REQUIRED', path, method, '/requestBody/required', false, true);
    if (oldBody || newBody) content(oldBody?.content, newBody?.content, path, method, '/requestBody', 'request');
    for (const status of keys(a.responses, b.responses)) {
      const oldResponse = dereference(before, a.responses?.[status]);
      const newResponse = dereference(after, b.responses?.[status]);
      const location = `/responses/${status}`;
      if (oldResponse && newResponse) compareResponseHeaders(oldResponse.headers, newResponse.headers, path, method, location);
      if (/^2\d\d$/.test(status)) {
        if (oldResponse && !newResponse) {
          report(b.responses?.['2XX'] || b.responses?.default ? 'NEEDS_ANALYSIS' : 'SUCCESS_STATUS_REMOVED',
            path, method, location, oldResponse, b.responses?.['2XX'] ?? b.responses?.default);
        } else if (oldResponse && newResponse) {
          content(oldResponse.content, newResponse.content, path, method, location, 'response');
          const skip = ignored('content', 'headers');
          if (!documentingOnly(omit(oldResponse, skip), omit(newResponse, skip))) {
            report('NEEDS_ANALYSIS', path, method, location + '/options', omit(oldResponse, skip), omit(newResponse, skip));
          }
        } else report('NEEDS_ANALYSIS', path, method, location, oldResponse, newResponse);
      } else if (!documentingOnly(oldResponse, newResponse) ||
          (definitionsChanged && canonical(oldResponse)?.includes('"$ref"'))) {
        report('NEEDS_ANALYSIS', path, method, location, oldResponse, newResponse);
      }
    }
    security(a.security, b.security, path, method);
    const skip = ignored('operationId', 'tags', 'parameters', 'requestBody', 'responses', 'security');
    if (!same(omit(a, skip), omit(b, skip))) report('NEEDS_ANALYSIS', path, method, '/operation', omit(a, skip), omit(b, skip));
  }

  for (const path of keys(before.paths, after.paths)) {
    if (!path.startsWith('/')) continue;
    const a = dereference(before, before.paths?.[path]);
    const b = dereference(after, after.paths?.[path]);
    if (a && !b) {
      report('PATH_REMOVED', path, null, '/paths', methods.filter((method) => a[method]), null);
      continue;
    }
    for (const method of methods) {
      const oldOperation = a?.[method];
      const newOperation = b?.[method];
      if (oldOperation && !newOperation) report('METHOD_REMOVED', path, method, '/operation', method, null);
      else if (!oldOperation && newOperation) report('OPERATION_ADDED', path, method, '/operation', null, method);
      else if (oldOperation && newOperation) operation(oldOperation, newOperation, a, b, path, method);
    }
    if (a && b) {
      const skip = ignored(...methods, 'parameters');
      if (!same(omit(a, skip), omit(b, skip))) report('NEEDS_ANALYSIS', path, null, '/pathOptions', omit(a, skip), omit(b, skip));
    }
  }

  const rootSkip = ignored('info', 'paths', 'components', 'security', 'tags');
  if (!same(omit(before, rootSkip), omit(after, rootSkip))) report('NEEDS_ANALYSIS', null, null, '/document', omit(before, rootSkip), omit(after, rootSkip));
  const componentSkip = new Set(['schemas', 'parameters', 'responses', 'requestBodies', 'securitySchemes', 'examples']);
  const otherBefore = omit(before.components, componentSkip);
  const otherAfter = omit(after.components, componentSkip);
  if (!documentingOnly(otherBefore, otherAfter, true)) {
    report('NEEDS_ANALYSIS', null, null, '/components', otherBefore, otherAfter);
  }
  if (!findings.length && !same(before, after)) {
    report(documentingOnly(before, after) ? 'DOCUMENTATION_CHANGED' : 'NEEDS_ANALYSIS', null, null, '/', null, null);
  }
  if (exceeded) {
    if (findings.length >= 240) {
      const replace = findings.findLastIndex(({ classification }) => classification !== 'breaking');
      if (replace >= 0) findings.splice(replace, 1);
      else findings.pop();
    }
    report('NEEDS_ANALYSIS', null, null, '/comparison-limit', null, 'Comparison limit reached');
  }
  return findings.sort((a, b) => `${a.path ?? ''}:${a.method ?? ''}:${a.location}:${a.rule}`
    .localeCompare(`${b.path ?? ''}:${b.method ?? ''}:${b.location}:${b.rule}`, 'en'));
}
