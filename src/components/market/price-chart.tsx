"use client";

import {
  Area,
  Bar,
  ComposedChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ChartPoint = { t: number; price: number; buy: number; sell: number };
export type ChartRange = "1H" | "1D" | "1W" | "ALL";

const RANGES: ChartRange[] = ["1H", "1D", "1W", "ALL"];

function timeLabel(t: number, range: ChartRange) {
  const d = new Date(t);
  if (range === "1H" || range === "1D") {
    return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { month: "short", day: "numeric" });
}

function ChartTooltip({
  active,
  payload,
  range,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
  range: ChartRange;
}) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-lg">
      <div className="eyebrow mb-1">
        {new Date(p.t).toLocaleString([], {
          month: range === "1H" || range === "1D" ? undefined : "short",
          day: range === "1H" || range === "1D" ? undefined : "numeric",
          hour: "numeric",
          minute: "2-digit",
        })}
      </div>
      <div className="num text-sm font-medium">{money(p.price)}</div>
      {(p.buy > 0 || p.sell > 0) && (
        <div className="num mt-1 flex gap-3 text-muted-foreground">
          {p.buy > 0 && <span className="text-up">▲ {p.buy} bought</span>}
          {p.sell > 0 && <span className="text-down">▼ {p.sell} sold</span>}
        </div>
      )}
    </div>
  );
}

/** Price as an area, volume as bars along the floor, both on one time axis. */
export function PriceChart({
  points,
  range,
  onRangeChange,
  fair,
  height = 340,
}: {
  points: ChartPoint[];
  range: ChartRange;
  onRangeChange: (range: ChartRange) => void;
  fair?: number;
  height?: number;
}) {
  const rising = points.length > 1 && points[points.length - 1].price >= points[0].price;
  const color = rising ? "var(--up)" : "var(--down)";
  const maxVolume = Math.max(1, ...points.map((p) => p.buy + p.sell));
  const prices = points.map((p) => p.price);
  const lo = Math.min(...prices, fair ?? Infinity);
  const hi = Math.max(...prices, fair ?? -Infinity);
  const pad = (hi - lo) * 0.12 || hi * 0.02 || 1;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-0.5 rounded-full border bg-panel p-1">
          {RANGES.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => onRangeChange(r)}
              className={cn(
                "num rounded-full px-3 py-1 text-xs font-semibold transition-colors",
                r === range ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {r}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <span className="h-0.5 w-3 rounded" style={{ background: color }} /> Price
          </span>
          {fair !== undefined && (
            <span className="flex items-center gap-1.5">
              <span className="h-0 w-3 border-t border-dashed border-muted-foreground" /> Fair value
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-sm bg-up/60" />
            <span className="size-2 rounded-sm bg-down/60" /> Volume
          </span>
        </div>
      </div>

      <div style={{ height }} className="-mx-2">
        {points.length < 2 ? (
          <div className="flex h-full items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground">
            No trading history yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
              <defs>
                <linearGradient id="price-fill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={color} stopOpacity={0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="t"
                type="number"
                domain={["dataMin", "dataMax"]}
                tickFormatter={(t) => timeLabel(t, range)}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11, fontFamily: "var(--font-sans)" }}
                axisLine={false}
                tickLine={false}
                minTickGap={48}
              />
              <YAxis
                yAxisId="price"
                orientation="right"
                domain={[lo - pad, hi + pad]}
                tickFormatter={(v) => money(v)}
                tick={{ fill: "var(--muted-foreground)", fontSize: 11, fontFamily: "var(--font-sans)" }}
                axisLine={false}
                tickLine={false}
                width={72}
              />
              <YAxis yAxisId="volume" hide domain={[0, maxVolume * 4]} />
              <Tooltip
                content={<ChartTooltip range={range} />}
                cursor={{ stroke: "var(--muted-foreground)", strokeDasharray: "3 3" }}
                isAnimationActive={false}
              />
              <Bar yAxisId="volume" dataKey="buy" stackId="v" fill="var(--up)" fillOpacity={0.55} isAnimationActive={false} />
              <Bar yAxisId="volume" dataKey="sell" stackId="v" fill="var(--down)" fillOpacity={0.55} isAnimationActive={false} />
              {fair !== undefined && (
                <ReferenceLine
                  yAxisId="price"
                  y={fair}
                  stroke="var(--muted-foreground)"
                  strokeDasharray="4 4"
                  strokeOpacity={0.7}
                />
              )}
              <Area
                yAxisId="price"
                type="monotone"
                dataKey="price"
                stroke={color}
                strokeWidth={2}
                fill="url(#price-fill)"
                dot={false}
                activeDot={{ r: 3.5, fill: color, stroke: "var(--background)", strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}
