import { buildReleaseLabel } from './label.js';

export function publishRelease(channel, version) {
  return { channel, label: buildReleaseLabel(channel, version) };
}
