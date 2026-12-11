export function buildReleaseLabel(channel: string, version: string) {
  return channel + '-' + version;
}
