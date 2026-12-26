import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { InningsScoreboard } from '../types/cricket.ts';

interface LiveChartsProps {
  innings: InningsScoreboard | null;
}

export function LiveCharts({ innings }: LiveChartsProps) {
  const overData =
    innings?.overSummaries.map((o) => ({
      over: `Ov ${o.displayOver}`,
      runs: o.runs,
      cumulative: o.cumulativeRuns,
      wickets: o.wickets,
      rate: o.runRate,
    })) ?? [];

  if (!innings || overData.length === 0) {
    return (
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-6 text-sm text-slate-400">
        Scoring charts will appear after the first over deliveries are logged.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5">
        <div className="flex items-baseline justify-between mb-4">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
            Runs Per Over
          </h3>
          <span className="text-xs text-slate-400">{innings.battingTeam}</span>
        </div>
        <div className="h-[210px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={overData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1C2940" vertical={false} />
              <XAxis dataKey="over" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
              <Tooltip
                cursor={{ fill: 'rgba(163,255,18,0.06)' }}
                contentStyle={{
                  backgroundColor: '#0F1728',
                  borderColor: '#1C2940',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#F8FAFC',
                }}
              />
              <Bar dataKey="runs" fill="#A3FF12" radius={[4, 4, 0, 0]} maxBarSize={32} name="Runs" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-xl border border-[#1C2940] bg-[#0B111E] p-5">
        <div className="flex items-baseline justify-between mb-4">
          <h3 className="font-display-athletic text-xl font-bold text-white tracking-wide">
            Scoring Progression
          </h3>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            Total {innings.runs}
          </span>
        </div>
        <div className="h-[210px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={overData} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#1C2940" vertical={false} />
              <XAxis dataKey="over" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
              <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0F1728',
                  borderColor: '#1C2940',
                  borderRadius: '8px',
                  fontSize: '12px',
                  color: '#F8FAFC',
                }}
              />
              <Line
                type="monotone"
                dataKey="cumulative"
                stroke="#A3FF12"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#A3FF12', strokeWidth: 0 }}
                activeDot={{ r: 5, fill: '#FFFFFF' }}
                name="Cumulative Runs"
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
