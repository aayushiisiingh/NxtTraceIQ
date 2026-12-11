import { getEncoding } from 'js-tiktoken';

export const encodingName = 'cl100k_base';
let encoder;

export function countTokens(text) {
  encoder ??= getEncoding(encodingName);
  return encoder.encode(text, [], []).length;
}
