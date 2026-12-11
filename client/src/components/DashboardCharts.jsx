import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

const style = { stroke: '#cbd5e1', fill: '#cbd5e1', fontSize: 12 };
const tooltip = { backgroundColor: '#0f172a', borderColor: '#475569', color: '#f1f5f9' };
const shortDay = (day) => day.slice(5);
const whole = (number) => new Intl.NumberFormat().format(number);

function Trend({ name, description, trend, series }) {
  return (
    <figure className="surface panel analytics-chart">
      <figcaption><h2>{name}</h2><p className="muted">{description}</p></figcaption>
      <div className="chart-frame" role="group" aria-label={name}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <LineChart data={trend} accessibilityLayer margin={{ top: 12, right: 16, left: 4, bottom: 4 }}>
            <CartesianGrid stroke="#334155" vertical={false} />
            <XAxis dataKey="day" tickFormatter={shortDay} tick={style} tickMargin={7} minTickGap={24} />
            <YAxis tick={style} width={58} tickFormatter={(value) => new Intl.NumberFormat(undefined, { notation: 'compact' }).format(value)} />
            <Tooltip contentStyle={tooltip} labelStyle={{ color: '#f1f5f9' }} />
            {series.map(({ key, label, color }) => <Line key={key} dataKey={key} name={label}
              stroke={color} strokeWidth={2} dot={trend.length <= 10} type="linear" isAnimationActive={false} />)}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <ul className="row chart-legend">{series.map(({ key, label, color }) => <li key={key}><span style={{ background: color }} />{label}</li>)}</ul>
    </figure>
  );
}

export default function DashboardCharts({ trend }) {
  return <>
    <div className="dashboard-charts">
      <Trend trend={trend} name="Context token trends" description="Baseline and optimized tokens by UTC day."
        series={[
          { key: 'baseline', label: 'Baseline tokens', color: '#a5b4fc' },
          { key: 'optimized', label: 'Optimized tokens', color: '#2dd4bf' },
        ]} />
      <Trend trend={trend} name="Retrieval latency" description="Mean retrieval latency for each active UTC day."
        series={[{ key: 'averageLatency', label: 'Mean latency (ms)', color: '#2dd4bf' }]} />
    </div>
    <details className="surface panel analytics-table-panel">
      <summary>View daily data and token savings</summary>
      <div className="table-scroll" tabIndex={0}>
        <table className="analytics-table"><caption className="sr-only">Daily totals, token savings, and mean latency</caption>
          <thead><tr>{['UTC day', 'Runs', 'Baseline', 'Optimized', 'Reduction', 'Latency'].map((value) => <th key={value} scope="col">{value}</th>)}</tr></thead>
          <tbody>{trend.map((point) => <tr key={point.day}>
            <th scope="row">{point.day}</th><td>{point.runs}</td><td>{whole(point.baseline)}</td><td>{whole(point.optimized)}</td>
            <td>{point.reductionPercent == null ? '—' : `${point.reductionPercent.toFixed(1)}%`}</td>
            <td>{point.averageLatency == null ? '—' : `${point.averageLatency.toFixed(1)} ms`}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </>;
}
