import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

import { Brand } from './Brand';
import { DownloadApkButton } from './DownloadApk';
import { RiskDisclaimer } from './RiskDisclaimer';

/** Split auth screen: pine brand panel on desktop, form column on paper. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-side">
        <Brand onDark size={38} large />
        <div className="auth-quote">
          <h1>
            Every folio,
            <br />
            <em>one clear picture.</em>
          </h1>
          <p>
            Fundmf gathers your CAMS and KFintech statements into one quiet
            ledger — live AMFI NAVs, scheme-wise gains and every transaction in
            one place.
          </p>
          <div className="auth-points">
            <div className="auth-point">
              <span>✓</span>
              <span>Statement sync from CAMS &amp; KFintech, no manual uploads</span>
            </div>
            <div className="auth-point">
              <span>✓</span>
              <span>Average-cost P&amp;L with official AMFI NAVs</span>
            </div>
            <div className="auth-point">
              <span>✓</span>
              <span>Admin-provisioned access — your data stays yours</span>
            </div>
          </div>
        </div>
        <div className="auth-foot-note">Powered by Compounding</div>
      </aside>

      <main className="auth-main">
        <div className="auth-mobile-head">
          <Brand />
          <Link className="small" to="/">
            ← Home
          </Link>
        </div>
        <div className="auth-card">{children}</div>
        <div className="auth-extra">
          <div className="auth-apk">
            <DownloadApkButton
              className="btn btn-outline btn-block"
              label="Download the Android app"
            />
          </div>
          <RiskDisclaimer onCanvas={false} />
        </div>
      </main>
    </div>
  );
}
