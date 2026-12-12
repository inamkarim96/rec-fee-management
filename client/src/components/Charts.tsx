import { useEffect, useId, useRef, useState } from 'react';
import { formatDateShort, formatMoney, formatMoneyShort } from '../lib/format';

interface Point {
  date: string;
  totalPaisa: number;
  transactions?: number;
}

/**
 * Tracks the rendered width of the chart container so the SVG can be drawn in
 * real CSS pixels. Without this the viewBox scales down on phones and the axis
 * labels become unreadably small.
 */
function useChartWidth(fallback = 320) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(fallback);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const update = () => {
      const next = Math.max(260, Math.round(node.getBoundingClientRect().width));
      setWidth(next);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return [ref, width] as const;
}

export function TrendChart({
  data,
  height = 200,
  tone = 'indigo',
}: {
  data: Point[];
  height?: number;
  tone?: 'indigo' | 'emerald';
}) {
  const gradientId = useId();
  const [containerRef, width] = useChartWidth();
  const padX = 10;
  const padTop = 12;
  const padBottom = 26;
  const innerHeight = height - padTop - padBottom;
  const max = Math.max(1, ...data.map((d) => d.totalPaisa));
  const step = data.length > 1 ? (width - padX * 2) / (data.length - 1) : 0;

  const points = data.map((d, index) => ({
    ...d,
    x: padX + index * step,
    y: padTop + innerHeight - (d.totalPaisa / max) * innerHeight,
  }));

  const line = points
    .map((p, index) => `${index === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const area = `${line} L ${(padX + (data.length - 1) * step).toFixed(1)} ${padTop + innerHeight} L ${padX} ${padTop + innerHeight} Z`;
  const stroke = tone === 'emerald' ? '#10b981' : '#6366f1';
  const fill = tone === 'emerald' ? '#34d399' : '#818cf8';
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(width / 68))));

  if (!data.length) {
    return <div className="flex h-40 items-center justify-center text-sm text-slate-400">No data yet.</div>;
  }

  return (
    <div className="w-full" ref={containerRef}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full"
        role="img"
        aria-label="Collection trend"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fill} stopOpacity="0.28" />
            <stop offset="100%" stopColor={fill} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <line
            key={ratio}
            x1={padX}
            x2={width - padX}
            y1={padTop + innerHeight * ratio}
            y2={padTop + innerHeight * ratio}
            stroke="#e2e8f0"
            strokeDasharray="4 6"
          />
        ))}
        <path d={area} fill={`url(#${gradientId})`} />
        <path d={line} fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, index) => (
          <g key={p.date}>
            <circle cx={p.x} cy={p.y} r={data.length > 20 ? 2 : 3.5} fill="#fff" stroke={stroke} strokeWidth="2" />
            <title>
              {formatDateShort(p.date)} — {formatMoney(p.totalPaisa)}
              {p.transactions !== undefined ? ` · ${p.transactions} txns` : ''}
            </title>
            {index % labelEvery === 0 || index === data.length - 1 ? (
              <text
                x={p.x}
                y={height - 6}
                textAnchor={index === 0 ? 'start' : index === data.length - 1 ? 'end' : 'middle'}
                className="fill-slate-400"
                fontSize="11"
              >
                {formatDateShort(p.date)}
              </text>
            ) : null}
          </g>
        ))}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
        <span>Peak {formatMoneyShort(max)}</span>
        <span>{data.length} days</span>
      </div>
    </div>
  );
}

export function BarChart({ data, height = 190 }: { data: Point[]; height?: number }) {
  const [containerRef, width] = useChartWidth();
  const padBottom = 26;
  const padTop = 10;
  const innerHeight = height - padTop - padBottom;
  const max = Math.max(1, ...data.map((d) => d.totalPaisa));
  const gap = data.length > 40 ? 2 : 4;
  const barWidth = data.length ? Math.max(3, (width - gap * (data.length - 1)) / data.length) : 0;
  const labelEvery = Math.max(1, Math.ceil(data.length / Math.max(2, Math.floor(width / 54))));

  if (!data.length) {
    return <div className="flex h-40 items-center justify-center text-sm text-slate-400">No data yet.</div>;
  }

  return (
    <div className="w-full" ref={containerRef}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full"
        role="img"
        aria-label="Daily collections"
      >
        {[0.25, 0.5, 0.75, 1].map((ratio) => (
          <line
            key={ratio}
            x1="0"
            x2={width}
            y1={padTop + innerHeight * ratio}
            y2={padTop + innerHeight * ratio}
            stroke="#e2e8f0"
            strokeDasharray="4 6"
          />
        ))}
        {data.map((d, index) => {
          const barHeight = Math.max(d.totalPaisa > 0 ? 3 : 0, (d.totalPaisa / max) * innerHeight);
          const x = index * (barWidth + gap);
          return (
            <g key={d.date}>
              <rect
                x={x}
                y={padTop + innerHeight - barHeight}
                width={barWidth}
                height={barHeight}
                rx={Math.min(3, barWidth / 2)}
                fill={d.totalPaisa > 0 ? '#6366f1' : '#e2e8f0'}
                opacity={d.totalPaisa > 0 ? 0.85 : 1}
              >
                <title>
                  {formatDateShort(d.date)} — {formatMoney(d.totalPaisa)}
                  {d.transactions !== undefined ? ` · ${d.transactions} txns` : ''}
                </title>
              </rect>
              {index % labelEvery === 0 || index === data.length - 1 ? (
                <text
                  x={x + barWidth / 2}
                  y={height - 6}
                  textAnchor="middle"
                  className="fill-slate-400"
                  fontSize="11"
                >
                  {formatDateShort(d.date)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
        <span>Peak {formatMoneyShort(max)}</span>
        <span>{data.length} days</span>
      </div>
    </div>
  );
}
