import { useState } from 'react';
import { Background, Controls, MarkerType, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';

export default function ImpactGraph({ impact }) {
  const [selected, setSelected] = useState(null);
  const maxDepth = Math.max(0, ...impact.consumers.map(({ distance }) => distance));
  const rows = new Map();
  const nodes = [
    { ...impact.target, distance: 0, classification: 'changed' },
    ...impact.consumers,
  ].map(({ id, label, distance, classification }) => {
    const row = rows.get(distance) ?? 0;
    rows.set(distance, row + 1);
    return {
      id, position: { x: (maxDepth - distance) * 240, y: row * 80 },
      data: { label }, className: `impact-node impact-${classification}`,
      ariaLabel: `${label}, ${classification}`, sourcePosition: 'right', targetPosition: 'left',
    };
  });
  const edges = impact.edges.map((edge, index) => ({
    id: `edge-${index}`, source: edge.source, target: edge.target, label: edge.origin,
    labelStyle: { fill: '#e2e8f0', fontSize: 12 }, labelBgStyle: { fill: '#0f172a' },
    style: { stroke: edge.origin === 'manual' ? '#a5b4fc' : '#5eead4', strokeDasharray: edge.origin === 'inferred' ? '5 4' : undefined },
    markerEnd: { type: MarkerType.ArrowClosed, color: edge.origin === 'manual' ? '#a5b4fc' : '#5eead4' },
    ariaLabel: `${edge.origin} dependency`,
  }));
  const consumer = impact.consumers.find(({ id }) => id === selected);
  const shown = consumer ?? (selected ? impact.target : null);

  return (
    <>
      <div className="impact-legend" role="group" aria-label="Diagram legend">
        <span className="role legend-changed">Changed API</span>
        <span className="role legend-direct">Direct consumer</span>
        <span className="role legend-indirect">Indirect consumer</span>
        <span className="muted">Solid links are registered. Dashed links are inferred. Arrows point to the provider.</span>
      </div>
      <div className="impact-canvas" role="group" aria-label="Interactive dependency impact">
        <ReactFlow nodes={nodes} edges={edges} fitView fitViewOptions={{ maxZoom: 1.2, padding: 0.3 }}
          minZoom={0.15} maxZoom={2.5} controlsPosition="bottom-left" colorMode="dark" nodesDraggable={false}
          nodesConnectable={false} onNodeClick={(_, node) => setSelected(node.id)}
          onNodeDoubleClick={(_, node) => setSelected(node.id)}>
          <Background color="#475569" />
          <Controls showInteractive={false} position="bottom-left" />
        </ReactFlow>
      </div>
      {shown && <p role="status" className="muted impact-selection">{shown.label} · {consumer ? `${consumer.classification} consumer` : 'changed API provider'}</p>}
    </>
  );
}
