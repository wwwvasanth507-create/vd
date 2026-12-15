import React, { useEffect, useMemo, useState } from 'react';
import type { MediaItem } from '../../shared/types';
import { MediaCard } from './MediaCard';

interface GalleryGridProps {
  items: MediaItem[];
  layout: 'masonry' | 'grid';
  selectedIds: Set<string>;
  selectMode: boolean;
  isTrash?: boolean;
  isAdmin?: boolean;
  onOpen: (item: MediaItem) => void;
  onToggleSelect: (id: string) => void;
  onToggleFavorite: (item: MediaItem) => void;
  onRestore?: (id: string) => void;
  onDeletePermanent?: (id: string) => void;
}

function getColumnCount(width: number): number {
  if (width >= 1440) return 5;
  if (width >= 1024) return 4;
  if (width >= 640) return 3;
  return 2;
}

export const GalleryGrid: React.FC<GalleryGridProps> = ({
  items,
  layout,
  selectedIds,
  selectMode,
  isTrash = false,
  isAdmin = false,
  onOpen,
  onToggleSelect,
  onToggleFavorite,
  onRestore,
  onDeletePermanent,
}) => {
  const [colCount, setColCount] = useState(() =>
    typeof window !== 'undefined' ? getColumnCount(window.innerWidth) : 3,
  );

  useEffect(() => {
    const onResize = () => {
      setColCount(getColumnCount(window.innerWidth));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const columns = useMemo(() => {
    if (layout === 'grid') return [];
    const buckets: MediaItem[][] = Array.from({ length: colCount }, () => []);
    const heights = new Array<number>(colCount).fill(0);

    for (const item of items) {
      let shortestIdx = 0;
      for (let i = 1; i < colCount; i++) {
        if (heights[i] < heights[shortestIdx]) {
          shortestIdx = i;
        }
      }
      buckets[shortestIdx].push(item);
      const ratio =
        item.width && item.height
          ? Math.min(1.85, Math.max(0.55, item.width / item.height))
          : 1;
      heights[shortestIdx] += 1 / ratio + 0.08;
    }

    return buckets;
  }, [items, colCount, layout]);

  if (layout === 'grid') {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-2.5 sm:gap-3.5">
        {items.map((item) => (
          <MediaCard
            key={item.id}
            item={item}
            layout="grid"
            selected={selectedIds.has(item.id)}
            selectMode={selectMode}
            isTrash={isTrash}
            isAdmin={isAdmin}
            onOpen={onOpen}
            onToggleSelect={onToggleSelect}
            onToggleFavorite={onToggleFavorite}
            onRestore={onRestore}
            onDeletePermanent={onDeletePermanent}
          />
        ))}
      </div>
    );
  }

  return (
    <div
      className="grid gap-2.5 sm:gap-3.5 items-start"
      style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
    >
      {columns.map((col, idx) => (
        <div key={idx} className="flex flex-col gap-2.5 sm:gap-3.5 min-w-0">
          {col.map((item) => (
            <MediaCard
              key={item.id}
              item={item}
              layout="masonry"
              selected={selectedIds.has(item.id)}
              selectMode={selectMode}
              isTrash={isTrash}
              isAdmin={isAdmin}
              onOpen={onOpen}
              onToggleSelect={onToggleSelect}
              onToggleFavorite={onToggleFavorite}
              onRestore={onRestore}
              onDeletePermanent={onDeletePermanent}
            />
          ))}
        </div>
      ))}
    </div>
  );
};
