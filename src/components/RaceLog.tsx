import React, { useEffect, useRef } from 'react';
import type { LogEntry } from '../engine/types';

interface RaceLogProps {
  logs: LogEntry[];
}

export const RaceLog: React.FC<RaceLogProps> = ({ logs }) => {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    // Scroll ONLY inside the log container (never scroll the outer browser window!)
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [logs.length]);

  const kindColor = (kind: LogEntry['kind']) => {
    switch (kind) {
      case 'power':
        return 'bg-amber-50 border-amber-200 text-amber-900';
      case 'roll':
        return 'bg-sky-50 border-sky-200 text-sky-900';
      case 'track':
        return 'bg-purple-50 border-purple-200 text-purple-900';
      case 'finish':
        return 'bg-emerald-50 border-emerald-300 text-emerald-900 font-bold';
      case 'system':
        return 'bg-slate-100 border-slate-200 text-slate-700';
      default:
        return 'bg-white border-slate-100 text-slate-700';
    }
  };

  return (
    <div className="bg-white rounded-3xl border-2 border-slate-200 p-4 shadow-sm flex flex-col h-[340px]">
      <h3 className="text-sm font-black text-slate-900 mb-2.5">赛场实时播报</h3>
      <div ref={listRef} className="flex-1 overflow-y-auto space-y-1.5 pr-1">
        {logs.map((entry) => (
          <div
            key={entry.id}
            className={`text-xs px-2.5 py-1.5 rounded-xl border leading-relaxed ${kindColor(entry.kind)}`}
          >
            {entry.message}
          </div>
        ))}
      </div>
    </div>
  );
};
