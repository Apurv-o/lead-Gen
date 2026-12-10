"use client";

export function HorizontalDistributionChart({
  title,
  subtitle,
  items,
  emptyLabel = "No recorded data yet.",
  accentColor = "#092B2B",
}: {
  title: string;
  subtitle?: string;
  items: Array<{ label: string; count: number; secondary?: string }>;
  emptyLabel?: string;
  accentColor?: string;
}) {
  const max = Math.max(1, ...items.map((i) => i.count));

  return (
    <div className="surface-card p-5">
      <div className="mb-4">
        <h3 className="text-sm font-semibold text-[#172424]">{title}</h3>
        {subtitle && <p className="mt-0.5 text-xs text-[#536360]">{subtitle}</p>}
      </div>
      {items.length === 0 ? (
        <div className="py-8 text-center text-xs text-[#536360]">{emptyLabel}</div>
      ) : (
        <div className="space-y-3">
          {items.map((item) => {
            const pct = Math.round((item.count / max) * 100);
            return (
              <div key={item.label}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="truncate font-medium text-[#172424]">{item.label}</span>
                  <span className="ml-2 shrink-0 font-mono tabular-nums text-[#536360]">
                    {item.count}
                    {item.secondary ? ` · ${item.secondary}` : ""}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECE6D8]">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.max(4, pct)}%`, backgroundColor: accentColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function AcquisitionBarChart({
  title,
  subtitle,
  series,
}: {
  title: string;
  subtitle?: string;
  series: Array<{ date: string; count: number }>;
}) {
  const max = Math.max(1, ...series.map((s) => s.count));

  return (
    <div className="surface-card p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#172424]">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-[#536360]">{subtitle}</p>}
        </div>
        <span className="font-mono text-xs text-[#536360] tabular-nums">
          {series.reduce((acc, s) => acc + s.count, 0)} total
        </span>
      </div>

      {series.length === 0 ? (
        <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-[#DDD7C8] text-xs text-[#536360]">
          No lead discovery dates recorded yet. Discover or add prospects to populate acquisition history.
        </div>
      ) : (
        <div className="flex h-44 items-end gap-2 pt-4">
          {series.map((point) => {
            const heightPct = Math.max(8, Math.round((point.count / max) * 100));
            return (
              <div
                key={point.date}
                className="group flex flex-1 flex-col items-center justify-end gap-1.5"
              >
                <div className="font-mono text-[10px] text-[#536360] opacity-0 transition-opacity group-hover:opacity-100 tabular-nums">
                  {point.count}
                </div>
                <div
                  title={`${point.date}: ${point.count} lead(s)`}
                  className="w-full max-w-[36px] rounded-t-md bg-[#092B2B] transition-colors group-hover:bg-[#E87543]"
                  style={{ height: `${heightPct}%` }}
                />
                <div className="truncate font-mono text-[10px] text-[#536360]">
                  {point.date.slice(5)}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
