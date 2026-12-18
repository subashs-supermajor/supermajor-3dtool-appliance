import React from 'react';
import { buildReadout, loadSeconds, type ReadoutRow } from '../../../utils/inspectReadout';
import type { GeometryStats } from '../../../utils/meshStats';
import { ModelItem, ProjectItem } from '../../../types';
import { ChartIcon, CheckCircleIcon, AlertTriangleIcon, AlertCircleIcon } from '../../icons';
import { useStore } from '../../../state/store';

interface InspectInspectorProps {
  model: ModelItem;
  project: ProjectItem;
  stats: {
    mb: number;
    tris: number;
    materials: number;
    drawCalls?: number;
  };
  /** Vertices, edges, textures, lines and face shapes; empty until counted. */
  geometry?: (GeometryStats & { textures: number; lines: number }) | null;
}

export const InspectInspector: React.FC<InspectInspectorProps> = ({
  model,
  project,
  stats,
  geometry,
}) => {
  const { budgets } = useStore();
  const cat = project?.cat || 'Eyewear';
  const budget = budgets[cat] || 60000;

  const readout = buildReadout({
    mb: stats.mb,
    tris: stats.tris,
    materials: stats.materials,
    drawCalls: stats.drawCalls,
    geometry,
    budget,
    category: cat,
  });

  const loadSecs = loadSeconds(stats.mb);
  const loadBarPct = Math.min(100, (loadSecs / 8) * 100);
  const loadBarColor = loadSecs > 5 ? 'var(--red)' : loadSecs > 3 ? 'var(--yellow)' : 'var(--green)';

  const getGlyph = (status: string) => {
    if (status === 'pass') return <CheckCircleIcon size={14} className="gl pass" />;
    if (status === 'warn') return <AlertTriangleIcon size={14} className="gl warn" />;
    return <AlertCircleIcon size={14} className="gl fail" />;
  };

  const renderRow = (r: ReadoutRow, withGlyph = true) => (
    <div key={r.key} className="irow has-tip" tabIndex={0}>
      {withGlyph && getGlyph(r.status)}
      <span className="k">{r.title}</span>
      <span className="v">{r.value}</span>
      <span className={`tip tip--${r.status}`} role="tooltip">{r.tip}</span>
    </div>
  );

  return (
    <div>
      <div className="rp-h">
        <div className="ic">
          <ChartIcon size={14} />
        </div>
        <div>
          <h3>Inspect</h3>
          <div className="t">Asset readout</div>
        </div>
      </div>

      <div className="rp-b">
        <div className="grp">
          <div className="gh">Geometry</div>
          <div>{readout.geometry.map((r) => renderRow(r))}</div>
        </div>

        <div className="grp">
          <div className="gh" title="Worked out from the triangles: flat triangles that meet along an edge count as one face.">
            Face shapes (estimated)
          </div>
          <div>{readout.shapes.map((r) => renderRow(r))}</div>
        </div>

        <div className="grp">
          <div className="gh">Delivery</div>
          <div className="irow has-tip" tabIndex={0}>
            <span className="k">{readout.delivery[0].title}</span>
            <span className="v">{readout.delivery[0].value}</span>
            <span className={`tip tip--${readout.delivery[0].status}`} role="tooltip">{readout.delivery[0].tip}</span>
          </div>
          <div className="bar">
            <i style={{ width: `${loadBarPct}%`, background: loadBarColor }} />
          </div>
          <div style={{ marginTop: '8px' }}>{renderRow(readout.delivery[1])}</div>
        </div>
      </div>
    </div>
  );
};
