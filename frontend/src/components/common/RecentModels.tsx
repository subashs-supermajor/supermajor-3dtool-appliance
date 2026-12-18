import React, { useEffect, useState } from 'react';
import { BoxIcon } from '../icons';
import { useAuth } from '../../context/AuthContext';
import { listRecentModels, saveRecentThumbnail, RecentModel } from '../../utils/recentModels';
import { renderModelThumbnail } from '../../utils/modelSnapshot';

interface Props {
  /** Imports the picked file, the same way a browsed or dropped file is. */
  onPick: (file: File) => void | Promise<void>;
}

/** The user's last imported models, under the drop zone. Empty until they import one. */
export const RecentModels: React.FC<Props> = ({ onPick }) => {
  const { currentUser } = useAuth();
  const userId = currentUser?.id || currentUser?.email || 'guest';
  const [models, setModels] = useState<RecentModel[]>([]);
  const [opening, setOpening] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const list = await listRecentModels(userId);
      if (!alive) return;
      setModels(list);
      // Previews are drawn here, while no model is on screen, one at a time.
      for (const m of list) {
        if (m.thumbnail || !alive) continue;
        const url = URL.createObjectURL(m.file);
        const thumbnail = await renderModelThumbnail(url, { width: 368, height: 288 }).catch(() => null);
        URL.revokeObjectURL(url);
        if (!thumbnail) continue;
        await saveRecentThumbnail(m.key, thumbnail);
        if (alive) setModels((prev) => prev.map((x) => (x.key === m.key ? { ...x, thumbnail } : x)));
      }
    })();
    return () => {
      alive = false;
    };
  }, [userId]);

  if (!models.length) return null;

  return (
    <div className="se-samples" aria-label="Recent models">
      <div className="se-samples-label">Recent Models</div>
      <div className="se-samples-row">
        {models.map((m) => {
          const name = m.fileName.replace(/\.(glb|gltf)$/i, '');
          return (
            <button
              key={m.key}
              type="button"
              className={`se-sample ${opening === m.key ? 'is-loading' : ''}`}
              disabled={!!opening}
              title={`Open ${name}`}
              onClick={async (e) => {
                e.stopPropagation();
                setOpening(m.key);
                try {
                  await onPick(new File([m.file], m.fileName, { type: m.file.type || 'model/gltf-binary' }));
                } finally {
                  setOpening(null);
                }
              }}
            >
              <span className="se-sample-img">
                {m.thumbnail ? <img src={m.thumbnail} alt="" draggable={false} /> : <BoxIcon size={22} />}
              </span>
              <span className="se-sample-name">{opening === m.key ? 'Loading…' : name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
