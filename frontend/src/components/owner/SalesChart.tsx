"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { formatAit } from "@/lib/utils";

type Point = { date: string; ait: number };

const dayLabel = (iso: string) => new Date(iso + "T12:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function niceStep(v: number) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/**
 * Daily sales, single series: one ink line + faint area, muted gridlines, the last value
 * direct-labelled, crosshair + tooltip on hover, and a table for screen readers.
 */
export function SalesChart({ data, height = 240 }: { data: Point[]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const m = { top: 16, right: 56, bottom: 28, left: 44 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;
  const { max, ticks, pts } = useMemo(() => {
    const top = Math.max(1, ...data.map((d) => d.ait)) * 1.08;
    const step = niceStep(top / 4);
    const max = Math.ceil(top / step) * step;
    const ticks = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step);
    const pts = data.map((d, i) => ({
      x: m.left + (data.length > 1 ? (i / (data.length - 1)) * iw : iw / 2),
      y: m.top + ih - (d.ait / max) * ih,
      ...d,
    }));
    return { max, ticks, pts };
  }, [data, iw, ih, m.left, m.top]);

  if (!data.length) return null;
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L${pts.at(-1)!.x},${m.top + ih} L${pts[0].x},${m.top + ih} Z`;
  const last = pts.at(-1)!;
  const h = hover !== null ? pts[hover] : null;
  const xLabelEvery = width < 520 ? 4 : 2;

  return (
    <div ref={ref} className="relative w-full" data-agent-id="sales-chart">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={`Daily sales over ${data.length} days, latest ${formatAit(last.ait)} AIT`}
        className="block select-none"
        onPointerMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const x = e.clientX - r.left;
          let best = 0;
          pts.forEach((p, i) => {
            if (Math.abs(p.x - x) < Math.abs(pts[best].x - x)) best = i;
          });
          setHover(best);
        }}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="sales-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="var(--text)" stopOpacity="0.10" />
            <stop offset="100%" stopColor="var(--text)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {ticks.map((t) => {
          const y = m.top + ih - (t / max) * ih;
          return (
            <g key={t}>
              <line x1={m.left} x2={m.left + iw} y1={y} y2={y} stroke="var(--border)" strokeWidth={1} strokeDasharray={t === 0 ? undefined : "2 4"} />
              <text x={m.left - 10} y={y} dy="0.32em" textAnchor="end" className="tabular fill-[var(--text-muted)] text-[11px]">
                {t >= 1000 ? `${(t / 1000).toFixed(t % 1000 ? 1 : 0)}k` : t}
              </text>
            </g>
          );
        })}
        {pts.map((p, i) =>
          i % xLabelEvery === (data.length - 1) % xLabelEvery ? (
            <text key={p.date} x={p.x} y={height - 8} textAnchor="middle" className="fill-[var(--text-muted)] text-[11px]">
              {dayLabel(p.date)}
            </text>
          ) : null,
        )}
        <path d={area} fill="url(#sales-area)" />
        <path d={line} fill="none" stroke="var(--text)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {/* direct label on the latest point */}
        <circle cx={last.x} cy={last.y} r={4} fill="var(--text)" stroke="var(--surface)" strokeWidth={2} />
        <text x={last.x + 10} y={last.y} dy="0.32em" className="tabular fill-[var(--text)] text-[12px] font-medium">
          {formatAit(last.ait)}
        </text>
        {h && (
          <g pointerEvents="none">
            <line x1={h.x} x2={h.x} y1={m.top} y2={m.top + ih} stroke="var(--border-strong)" strokeWidth={1} />
            <circle cx={h.x} cy={h.y} r={5} fill="var(--text)" stroke="var(--surface)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {h && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-lg border border-border bg-surface px-3 py-2 shadow-pop"
          style={{ left: Math.min(Math.max(h.x, 70), width - 70), top: h.y - 10 }}
        >
          <p className="text-[11px] text-muted">{dayLabel(h.date)}</p>
          <p className="tabular text-[13px] font-medium text-fg">{formatAit(h.ait)} AIT</p>
        </div>
      )}
      <table className="sr-only">
        <caption>Daily sales in AIT</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.date}>
              <th scope="row">{d.date}</th>
              <td>{d.ait}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
