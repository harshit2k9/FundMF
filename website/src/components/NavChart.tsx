import type { NavPoint } from '../lib/types';

const WIDTH = 720;
const HEIGHT = 220;
const PAD_X = 12;
const PAD_TOP = 18;
const PAD_BOTTOM = 14;

export function NavChart({
  points,
  positive = true,
}: {
  points: NavPoint[];
  positive?: boolean;
}) {
  if (points.length < 2) {
    return (
      <div className="chart-empty">
        Not enough NAV history to draw a chart yet.
      </div>
    );
  }

  const navs = points.map((point) => point.nav);
  let min = Math.min(...navs);
  let max = Math.max(...navs);
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  const innerW = WIDTH - PAD_X * 2;
  const innerH = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const xy = points.map((point, index) => {
    const x = PAD_X + (index / (points.length - 1)) * innerW;
    const y = PAD_TOP + (1 - (point.nav - min) / span) * innerH;
    return { x, y };
  });

  const line = xy.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${PAD_X},${HEIGHT - PAD_BOTTOM} ${line} ${WIDTH - PAD_X},${HEIGHT - PAD_BOTTOM}`;
  const stroke = positive ? '#0d9488' : '#dc6868';
  const fillId = `nav-grad-${positive ? 'up' : 'down'}`;
  const first = points[0];
  const last = points[points.length - 1];
  const lastPoint = xy[xy.length - 1];

  const shortDate = (iso: string): string => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  };

  return (
    <div className="nav-chart">
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`NAV history from ${first.date} to ${last.date}`}
      >
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={stroke} stopOpacity="0.22" />
            <stop offset="100%" stopColor={stroke} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((fraction) => (
          <line
            key={fraction}
            x1={PAD_X}
            x2={WIDTH - PAD_X}
            y1={PAD_TOP + innerH * fraction}
            y2={PAD_TOP + innerH * fraction}
            stroke="#e4ebef"
            strokeWidth="1"
          />
        ))}
        <polygon points={area} fill={`url(#${fillId})`} />
        <polyline
          points={line}
          fill="none"
          stroke={stroke}
          strokeWidth="2.4"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle cx={lastPoint.x} cy={lastPoint.y} r="4" fill={stroke} />
      </svg>
      <div className="chart-axis">
        <span>
          {shortDate(first.date)} · {first.nav.toFixed(4)}
        </span>
        <span>
          {shortDate(last.date)} · {last.nav.toFixed(4)}
        </span>
      </div>
    </div>
  );
}
