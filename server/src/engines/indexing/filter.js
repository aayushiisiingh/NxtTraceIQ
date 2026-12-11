import { extname } from 'node:path';
import { createHash } from 'node:crypto';

export const limits = Object.freeze({
  fileBytes: 32 * 1024,
  lineCharacters: 4096,
  repositoryBytes: 384 * 1024,
  files: 120,
  remoteFiles: 35,
  entries: 5000,
  chunks: 750,
  timeoutMs: 35000,
});

const extensions = new Set(['.js', '.jsx', '.ts', '.tsx', '.json', '.yaml', '.yml', '.md', '.mjs', '.cjs', '.mts', '.cts']);
const blockedSegments = /^(?:\.|node_modules$|vendor$|dist$|build$|coverage$|out$|generated$|secrets?$|credentials?$|private$)/i;
const blockedFiles = /(?:^|[._-])(?:secrets?|credentials?|passwords?|private[-_.]?keys?|generated|bundle|min)(?:[._-]|$)|^(?:package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock)$/i;
const secretPatterns = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\b(?:gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|(?:AKIA|ASIA)[A-Z0-9]{16}|sk[-_](?:live[-_])?[a-z0-9_-]{20,}|xox[baprs]-[a-z0-9-]{12,}|AIza[a-z0-9_-]{30,})\b/i,
  /\b(?:https?|mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis):\/\/[^\s/:@]+:[^\s/@]+@/i,
  /\beyJ[a-z0-9_-]{8,}\.eyJ[a-z0-9_-]{8,}\.[a-z0-9_-]{10,}/i,
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|token|client[_-]?secret|authorization|database[_-]?url|connection[_-]?string)["']?\s*(?:=|:)\s*(?:["'][^"'\r\n]{3,}["']|[a-z0-9_+./=-]{12,}(?=\s|$))/i,
];

export function safePath(path) {
  if (typeof path !== 'string' || !path.length || path.length > 240 || /[\\:\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(path)) return false;
  return path.split('/').every((part) => part && part !== '.' && part !== '..');
}

export function allowedDirectory(path) {
  return safePath(path) && path.split('/').every((part) => !blockedSegments.test(part));
}

export function eligiblePath(path) {
  return allowedDirectory(path) && !blockedFiles.test(path.split('/').at(-1)) &&
    !secretPatterns.some((pattern) => pattern.test(path)) &&
    extensions.has(extname(path).toLowerCase());
}

export function safeSource(bytes) {
  if (!bytes.length || bytes.length > limits.fileBytes) return null;
  let content;
  try {
    content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
  if (!content.trim() || /\p{Cc}/u.test(content.replace(/[\t\r\n]/g, ''))) return null;
  if (secretPatterns.some((pattern) => pattern.test(content))) return null;
  const normalized = content.replace(/\r\n?/g, '\n');
  return normalized.split('\n').some((line) => line.length > limits.lineCharacters) ? null : normalized;
}

export function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}
