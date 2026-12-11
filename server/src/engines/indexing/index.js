import { posix } from 'node:path';
import ts from 'typescript';
import { ApiError } from '../../middleware/errors.js';
import { countTokens } from '../retrieval/tokens.js';
import { hash, limits } from './filter.js';

const sourceExtensions = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.mts', '.cts'];
const byCodePoint = (first, second) => first < second ? -1 : first > second ? 1 : 0;
const unique = (names) => [...new Set(names)].sort(byCodePoint);

function syntax(file) {
  const ast = ts.createSourceFile(file.path, file.content, ts.ScriptTarget.Latest, false);
  const imports = new Set();
  const statements = [];
  function inspect(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteralLike(node.moduleSpecifier)) imports.add(node.moduleSpecifier.text);
    } else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
      const value = node.moduleReference.expression;
      if (value && ts.isStringLiteralLike(value)) imports.add(value.text);
    } else if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteralLike(node.arguments[0])) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === 'require')) {
        imports.add(node.arguments[0].text);
      }
    }
  }
  const queue = [ast];
  while (queue.length) {
    const node = queue.pop();
    inspect(node);
    ts.forEachChild(node, (child) => { queue.push(child); });
  }

  for (const node of ast.statements) {
    const names = [];
    if (node.name && ts.isIdentifier(node.name)) names.push(node.name.text);
    if (ts.isVariableStatement(node)) {
      for (const declaration of node.declarationList.declarations) {
        if (ts.isIdentifier(declaration.name)) names.push(declaration.name.text);
      }
    }
    const exports = [];
    if (node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) exports.push(...names);
    if (node.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword) || ts.isExportAssignment(node)) exports.push('default');
    if (ts.isExportDeclaration(node) && node.exportClause && ts.isNamedExports(node.exportClause)) {
      exports.push(...node.exportClause.elements.map(({ name }) => name.text));
    }
    const line = ast.getLineAndCharacterOfPosition(node.getStart(ast)).line;
    const boundary = ast.getLineAndCharacterOfPosition(node.getFullStart()).line;
    statements.push({ line, boundary, names, exports });
  }
  return { statements, imports: unique(imports).filter((value) => value.length <= 200 && !/[\p{Cc}\s]/u.test(value)) };
}

function chunkFile(file, statements) {
  const lines = file.content.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const boundaries = unique([0, ...statements.map(({ boundary }) => boundary), lines.length]).sort((a, b) => a - b);
  // Group neighboring declarations up to a target of 28 lines.
  const cuts = [0];
  let cursor = 0;
  while (cursor < lines.length) {
    const end = Math.min(lines.length, cursor + 28);
    const candidates = boundaries.filter((boundary) => boundary > cursor && boundary <= end);
    cursor = candidates.at(-1) ?? end;
    cuts.push(cursor);
  }

  const chunks = [];
  for (let index = 1; index < cuts.length; index += 1) {
    const start = cuts[index - 1];
    const end = cuts[index];
    const content = lines.slice(start, end).join('\n');
    if (!content.trim()) continue;
    const included = statements.filter(({ line }) => line >= start && line < end);
    chunks.push({
      path: file.path, type: posix.extname(file.path).slice(1).toLowerCase(), startLine: start + 1, endLine: end,
      content, hash: hash(content), tokens: countTokens(content),
      symbols: unique(included.flatMap(({ names }) => names)).slice(0, 80),
      exports: unique(included.flatMap((entry) => entry.exports)).slice(0, 80),
    });
  }
  return chunks;
}

function relativeTarget(from, target, filePaths) {
  const path = posix.normalize(posix.join(posix.dirname(from), target));
  if (path.startsWith('../') || path === '..') return null;
  const extension = posix.extname(path);
  const stem = sourceExtensions.includes(extension) ? path.slice(0, -extension.length) : path;
  return [
    path,
    ...sourceExtensions.map((ext) => `${stem}${ext}`),
    ...sourceExtensions.map((ext) => `${path}/index${ext}`),
    `${path}.json`,
  ].find((candidate) => filePaths.has(candidate));
}

function dependency(file, specifier, paths) {
  if (/^\.\.?\//.test(specifier)) {
    const target = relativeTarget(file, specifier, paths);
    return target ? { file, target, kind: 'relative' } : null;
  }
  const packageName = /^(?:@[\w.-]+\/[\w.-]+|[\w.-]+)(?:\/|$)/.exec(specifier)?.[0].replace(/\/$/, '');
  if (packageName || /^node:[\w/]+$/.test(specifier)) return { file, target: packageName ?? specifier, kind: 'package' };
  return null;
}

function packageMetadata(files) {
  const manifest = files.find(({ path }) => path === 'package.json');
  if (!manifest) return {};
  try {
    const parsed = JSON.parse(manifest.content);
    const name = typeof parsed.name === 'string' && /^(?:@[\w.-]+\/)?[\w.-]+$/.test(parsed.name) && parsed.name.length <= 180
      ? parsed.name : undefined;
    const packages = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
      .flatMap((key) => Object.keys(parsed[key] ?? {}))
      .filter((key) => /^(?:@[\w.-]+\/)?[\w.-]+$/.test(key) && key.length <= 180);
    return { name, packages: unique(packages) };
  } catch {
    return {};
  }
}

export function buildIndex({ files, revision }, signal = AbortSignal.timeout(limits.timeoutMs), duration = limits.timeoutMs) {
  const deadline = Date.now() + duration;
  if (!files.length) throw new ApiError(422, 'NO_ELIGIBLE_FILES', 'No eligible source files remain after filtering. Try a supported repository.');
  const paths = new Set(files.map(({ path }) => path));
  const chunks = [];
  const edges = [];
  const fileImports = [];
  const metadata = packageMetadata(files);
  for (const file of files) {
    signal.throwIfAborted();
    if (Date.now() >= deadline) throw new DOMException('Indexing timed out.', 'TimeoutError');
    const isCode = sourceExtensions.includes(posix.extname(file.path).toLowerCase());
    const { statements, imports } = isCode ? syntax(file) : { statements: [], imports: [] };
    if (imports.length) fileImports.push({ path: file.path, imports });
    for (const specifier of imports) {
      const edge = dependency(file.path, specifier, paths);
      if (edge) edges.push(edge);
    }
    chunks.push(...chunkFile(file, statements));
    if (chunks.length > limits.chunks || edges.length > 1500 || imports.length > 200) {
      throw new ApiError(422, 'INDEX_LIMIT', 'The source generates too many chunks or dependencies. Try a smaller repository.');
    }
  }
  for (const target of metadata.packages ?? []) edges.push({ file: 'package.json', target, kind: 'package' });
  const distinctEdges = [...new Map(edges.map((edge) => [JSON.stringify(edge), edge])).values()];
  if (distinctEdges.length > 1500) {
    throw new ApiError(422, 'INDEX_LIMIT', 'The source generates too many dependencies. Try a smaller repository.');
  }
  return { revision, packageName: metadata.name, files: files.length, chunks, fileImports, edges: distinctEdges };
}
