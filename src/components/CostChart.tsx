import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatMoney } from '../lib/format';

/** One measure, so one colour and no legend. The same amounts are in the tables beside it. */
export default function CostChart({ data, label }: { data: { name: string; value: number }[]; label: string }) {
  const largest = Math.max(...data.map((d) => d.value), 1);
  return (
    <div role="img" aria-label={label}>
      {/* The chart library clears its chart when the page resizes for printing, so print uses plain bars. */}
      <div className="print-only">
        {data.map((d) => (
          <div key={d.name} className="flex items-center gap-2 py-1 text-sm">
            <span className="w-32 shrink-0">{d.name}</span>
            <span className="flex-1"><span className="block h-3 rounded-r bg-accent" style={{ width: `${(d.value / largest) * 100}%` }} /></span>
            <span className="w-24 shrink-0 text-end">{formatMoney(Math.round(d.value))}</span>
          </div>
        ))}
      </div>
      <div className="no-print">
        <ResponsiveContainer width="100%" height={data.length * 36 + 8}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 84, bottom: 0, left: 0 }} accessibilityLayer={false}>
            <XAxis type="number" hide domain={[0, 'dataMax']} />
            <YAxis
              type="category" dataKey="name" width={96} interval={0}
              tick={{ fill: 'var(--c-ink)', fontSize: 12 }} axisLine={{ stroke: 'var(--c-line)' }} tickLine={false}
            />
            <Tooltip
              cursor={{ fill: 'var(--c-sunken)' }}
              content={({ active, payload }) => (active && payload?.length ? (
                <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">
                  {payload[0].payload.name}: <b>{formatMoney(Math.round(payload[0].payload.value))}</b>
                </div>
              ) : null)}
            />
            <Bar dataKey="value" fill="var(--c-accent)" barSize={18} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey="value" position="right" formatter={(v) => formatMoney(Math.round(Number(v)))} fill="var(--c-ink)" fontSize={12} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
