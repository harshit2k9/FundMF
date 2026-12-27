import { Link } from 'react-router-dom';

/** Logo + wordmark. Uses the app icon artwork from /logo.png. */
export function Brand({
  onDark = false,
  size = 34,
  to = '/',
  large = false,
}: {
  onDark?: boolean;
  size?: number;
  to?: string;
  large?: boolean;
}) {
  return (
    <Link
      to={to}
      className={`brand${onDark ? ' on-dark' : ''}${large ? ' size-lg' : ''}`}
      aria-label="Fundmf home"
    >
      <img src="/logo.png" alt="" width={size} height={size} />
      <span>
        <span className="brand-name" style={{ display: 'block' }}>
          Fundmf
        </span>
        <span className="brand-tag" style={{ display: 'block' }}>
          Powered by Compounding
        </span>
      </span>
    </Link>
  );
}
