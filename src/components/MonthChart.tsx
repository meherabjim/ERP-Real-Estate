import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useApp } from '../context/App';
import { formatMoney } from '../lib/format';

/** Spending by month. One measure, so one colour and no legend. The table below the chart has the same amounts. */
export default function MonthChart({ data, label }: { data: { month: string; spent: number }[]; label: string }) {
  const { lang } = useApp();
  const short = (n: number) => (Math.abs(n) >= 1e5 ? `${n < 0 ? '−' : ''}৳${Number((Math.abs(n) / 1e5).toFixed(1))}${lang === 'bn' ? ' লাখ' : 'L'}` : formatMoney(n));
  const name = (month: string) => `${month.slice(5, 7)}/${month.slice(0, 4)}`;
  return (
    <div role="img" aria-label={label} className="no-print">
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }} accessibilityLayer={false}>
          <CartesianGrid vertical={false} stroke="var(--c-line)" strokeOpacity={0.6} />
          <XAxis dataKey="month" tickFormatter={name} minTickGap={24} tick={{ fill: 'var(--c-muted)', fontSize: 12 }} axisLine={{ stroke: 'var(--c-line)' }} tickLine={false} />
          <YAxis width={76} tickFormatter={short} tick={{ fill: 'var(--c-muted)', fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip
            cursor={{ fill: 'var(--c-sunken)' }}
            content={({ active, payload }) => (active && payload?.length ? (
              <div className="rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg">
                {name(payload[0].payload.month)}: <b>{formatMoney(payload[0].payload.spent)}</b>
              </div>
            ) : null)}
          />
          <Bar dataKey="spent" fill="var(--c-accent)" maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
