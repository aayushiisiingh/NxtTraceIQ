export function assessImpact(graph, { repositoryId, service, name }) {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const root = repositoryId ? `repository:${repositoryId}` : `service:${service}`;
  const label = (id) => nodes.get(id)?.label ?? (id === root ? service ?? name : id);
  const collapse = (id) => {
    const node = nodes.get(id);
    return node?.repositoryId ? `repository:${node.repositoryId}` : id;
  };
  const mapTarget = (id) => service && (id === `service:${service}` || id === `package:${service}`) ? root : id;
  const incoming = new Map();
  const relationships = new Map();
  for (const edge of graph.edges) {
    const source = collapse(edge.source);
    const target = mapTarget(collapse(edge.target));
    if (source === target || !['service', 'package'].includes(edge.kind)) continue;
    if (edge.kind === 'package' && edge.target !== `package:${service}`) continue;
    const relation = {
      source, target, origin: edge.origin, file: nodes.get(edge.source)?.kind === 'file' ? nodes.get(edge.source).label : null,
    };
    const list = incoming.get(target) ?? [];
    list.push(relation);
    incoming.set(target, list);
  }

  const visits = new Map([[root, { distance: 0, via: [] }]]);
  const queue = [root];
  for (const current of queue) {
    const edges = (incoming.get(current) ?? []).sort((a, b) =>
      a.source.localeCompare(b.source, 'en') || b.origin.localeCompare(a.origin, 'en') ||
      (a.file ?? '').localeCompare(b.file ?? '', 'en'),
    );
    for (const relation of edges) {
      const { source } = relation;
      const key = JSON.stringify([source, current, relation.origin, relation.file]);
      relationships.set(key, relation);
      if (visits.has(source)) continue;
      const parent = visits.get(current);
      visits.set(source, { distance: parent.distance + 1, via: [relation, ...parent.via] });
      queue.push(source);
    }
  }
  const consumers = [...visits].filter(([id]) => id !== root).map(([id, visit]) => ({
    id, label: label(id), distance: visit.distance, classification: visit.distance === 1 ? 'direct' : 'indirect',
    via: visit.via.map((edge) => ({ ...edge, sourceLabel: label(edge.source), targetLabel: label(edge.target) })),
  }));
  // Preserve one evidence edge per endpoints and origin for a readable diagram.
  const edges = [...new Map([...relationships.values()].map((edge) => [
    JSON.stringify([edge.source, edge.target, edge.origin]), edge,
  ])).values()];
  return { target: { id: root, label: label(root), apiName: name }, consumers, edges };
}
