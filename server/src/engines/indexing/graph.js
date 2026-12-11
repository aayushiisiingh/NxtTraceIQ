export const fileNode = (repositoryId, path) => `file:${repositoryId}:${path}`;

export function buildGraph(repositories) {
  const nodes = new Map();
  const edges = [];
  const packages = new Map();
  const connect = (source, target, kind, origin = 'inferred') => edges.push({ source, target, kind, origin });

  for (const repo of repositories) {
    const name = repo.snapshot?.packageName;
    if (!name) continue;
    const group = packages.get(name) ?? [];
    group.push(repo);
    packages.set(name, group);
  }

  for (const repo of repositories) {
    const repoNode = `repository:${repo.id}`;
    nodes.set(repoNode, { id: repoNode, kind: 'repository', label: repo.name });
    for (const path of new Set((repo.snapshot?.chunks ?? []).map((chunk) => chunk.path))) {
      const id = fileNode(repo.id, path);
      nodes.set(id, { id, kind: 'file', label: path, repositoryId: repo.id });
      connect(repoNode, id, 'contains');
    }
    for (const edge of repo.snapshot?.edges ?? []) {
      const source = fileNode(repo.id, edge.file);
      if (edge.kind === 'relative') {
        connect(source, fileNode(repo.id, edge.target), 'relative');
        continue;
      }
      const providers = packages.get(edge.target) ?? [];
      if (providers.length === 1 && providers[0].id !== repo.id) {
        connect(source, `repository:${providers[0].id}`, 'service');
      } else {
        const id = `package:${edge.target}`;
        nodes.set(id, { id, kind: 'package', label: edge.target });
        connect(source, id, 'package');
      }
    }
    for (const name of repo.manualServices ?? []) {
      const providers = packages.get(name) ?? [];
      if (providers.length === 1 && providers[0].id !== repo.id) {
        connect(repoNode, `repository:${providers[0].id}`, 'service', 'manual');
      } else {
        const id = `service:${name}`;
        nodes.set(id, { id, kind: 'service', label: name });
        connect(repoNode, id, 'service', 'manual');
      }
    }
  }
  return { nodes: [...nodes.values()], edges };
}
