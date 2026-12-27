import { Link } from 'react-router-dom';

import { Brand } from '../components/Brand';
import { DownloadApkButton } from '../components/DownloadApk';
import { RISK_DISCLAIMER_TEXT } from '../components/RiskDisclaimer';

const FEATURES = [
  {
    no: '01',
    title: 'Statements arrive on their own',
    body: 'CAMS and KFintech emails are read as they land. Every transaction is matched to your PAN and folio, with duplicates skipped.',
    tag: 'CAMS · KFintech',
  },
  {
    no: '02',
    title: 'Official AMFI NAVs, right scheme',
    body: 'Holdings are valued from the daily AMFI NAV file. RTA scheme codes are converted to the correct AMFI code by name, never the wrong plan.',
    tag: 'AMFI NAVAll.txt',
  },
  {
    no: '03',
    title: 'Scheme details on tap',
    body: 'Open any holding to see fund house, category, plan, option, ISIN, trailing 1Y / 3Y / 5Y returns and a five-year NAV history.',
    tag: 'History + returns',
  },
  {
    no: '04',
    title: 'Average-cost P&L you can check',
    body: 'Invested, current value, absolute gain and annualised return — per scheme and for the whole portfolio, worked the same way every time.',
    tag: 'Scheme-wise and total',
  },
  {
    no: '05',
    title: 'Reports you can keep',
    body: 'Download a PDF portfolio statement, a holdings schedule or the full transaction ledger as CSV whenever you need them.',
    tag: 'PDF · CSV',
  },
  {
    no: '06',
    title: 'A quiet admin desk',
    body: 'Your advisor provisions clients, approves access and runs statement syncs from one place. You only ever see your own folios.',
    tag: 'Admin-provisioned access',
  },
];

const STEPS = [
  {
    no: '01',
    title: 'Get provisioned',
    body: 'Share your PAN with the Fundmf admin. Your profile is created with your email and approved for access.',
  },
  {
    no: '02',
    title: 'Statements sync',
    body: 'Sign in with your email. CAMS and KFintech statements are picked up from the Fundmf inbox and added to your ledger.',
  },
  {
    no: '03',
    title: 'Follow your portfolio',
    body: 'See live value, scheme-wise gains, every transaction and NAV history. Export a statement whenever you want one.',
  },
];

const QUESTIONS = [
  {
    q: 'Where does the NAV data come from?',
    a: 'Live NAVs come from AMFI’s official daily NAV file. Scheme history and trailing returns come from api.mfapi.in. If a statement carries only the registrar’s scheme code, Fundmf converts it to the AMFI scheme code before fetching the NAV.',
  },
  {
    q: 'How is my return calculated?',
    a: 'Fundmf uses the average-cost method. Purchases add units and cost, redemptions remove units and the average cost of those units, and the latest NAV values what is left. Each scheme also shows its own annualised return (CAGR).',
  },
  {
    q: 'Who can see my portfolio?',
    a: 'Only you and the Fundmf admin who provisions your account. Data is stored in Firebase and scoped to your PAN and login; the admin panel is hidden from investors and every write is checked by Firestore security rules.',
  },
  {
    q: 'Is there an Android app?',
    a: 'Yes. The Android app uses the same account and data as this website. Download the APK from this page and install it on your phone. The website works in any modern browser.',
  },
  {
    q: 'Is Fundmf investment advice?',
    a: 'No. Fundmf is a tracking tool. It shows your holdings and how they are valued — it does not recommend funds or give investment advice.',
  },
];

function PreviewCard() {
  return (
    <div className="l-mock-wrap" aria-label="Portfolio preview" role="img">
      <div className="l-mock">
        <div className="l-mock-top">
          <span className="l-mock-tag">Portfolio value · preview</span>
          <span className="chip chip-terra">Live AMFI NAV</span>
        </div>
        <div className="l-mock-value">₹18,42,650</div>
        <div>
          <span className="l-mock-delta">▲ +₹3,48,210 · +23.3%</span>
        </div>

        <div className="l-mock-bars">
          <div className="l-mock-bar-row">
            <span>Large cap fund</span>
            <span className="l-mock-track">
              <i style={{ width: '42%', background: '#143d2e' }} />
            </span>
            <b>42%</b>
          </div>
          <div className="l-mock-bar-row">
            <span>Flexi cap fund</span>
            <span className="l-mock-track">
              <i style={{ width: '33%', background: '#4b8a6c' }} />
            </span>
            <b>33%</b>
          </div>
          <div className="l-mock-bar-row">
            <span>Banking &amp; PSU debt</span>
            <span className="l-mock-track">
              <i style={{ width: '25%', background: '#bf6237' }} />
            </span>
            <b>25%</b>
          </div>
        </div>

        <div className="l-mock-rows">
          <div className="l-mock-row">
            <div style={{ minWidth: 0 }}>
              <div className="l-mock-row-name">HDFC Large Cap Fund</div>
              <div className="l-mock-row-sub">Regular · Growth · AMFI 102000</div>
            </div>
            <div className="l-mock-row-val">
              ₹7,73,900
              <div className="tiny gain">+21.4%</div>
            </div>
          </div>
          <div className="l-mock-row">
            <div style={{ minWidth: 0 }}>
              <div className="l-mock-row-name">Parag Parikh Flexi Cap Fund</div>
              <div className="l-mock-row-sub">Direct · Growth · AMFI 122639</div>
            </div>
            <div className="l-mock-row-val">
              ₹6,12,480
              <div className="tiny gain">+28.1%</div>
            </div>
          </div>
          <div className="l-mock-row">
            <div style={{ minWidth: 0 }}>
              <div className="l-mock-row-name">Aditya Birla SL Banking &amp; PSU</div>
              <div className="l-mock-row-sub">Direct · IDCW · AMFI 119551</div>
            </div>
            <div className="l-mock-row-val">
              ₹4,56,270
              <div className="tiny gain">+9.6%</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="landing">
      <header className="l-header">
        <div className="l-wrap l-header-inner">
          <Brand />
          <nav className="l-nav" aria-label="Sections">
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <a href="#questions">Questions</a>
          </nav>
          <div className="l-actions">
            <Link className="btn btn-ghost btn-sm" to="/login">
              Sign in
            </Link>
            <Link className="btn btn-primary btn-sm" to="/signup">
              Get started
            </Link>
          </div>
        </div>
      </header>

      <main>
        <section className="l-hero">
          <div className="l-wrap l-hero-grid">
            <div>
              <span className="eyebrow">Mutual fund tracking, made calm</span>
              <h1 className="l-h1">
                Your mutual funds.
                <br />
                One clear <em>ledger.</em>
              </h1>
              <p className="l-lede">
                Fundmf turns your CAMS and KFintech statements into a single,
                truthful view of what you own — valued with official AMFI NAVs,
                scheme by scheme, transaction by transaction.
              </p>
              <div className="l-cta">
                <Link className="btn btn-primary btn-lg" to="/login">
                  Sign in to your portfolio
                </Link>
                <Link className="btn btn-outline btn-lg" to="/signup">
                  Create account
                </Link>
              </div>
              <div className="l-trust">
                <span>
                  <b>✓</b> Official AMFI NAVs
                </span>
                <span>
                  <b>✓</b> Average-cost accounting
                </span>
                <span>
                  <b>✓</b> Admin-provisioned access
                </span>
              </div>
            </div>
            <PreviewCard />
          </div>
        </section>

        <section className="l-strip" aria-label="At a glance">
          <div className="l-wrap l-strip-grid">
            <div className="l-strip-cell">
              <strong>CAMS + KFintech</strong>
              <span>Statements sync automatically</span>
            </div>
            <div className="l-strip-cell">
              <strong>Daily 9 AM IST</strong>
              <span>Scheduled statement sync</span>
            </div>
            <div className="l-strip-cell">
              <strong>Live AMFI NAV</strong>
              <span>Official end-of-day values</span>
            </div>
            <div className="l-strip-cell">
              <strong>PDF + CSV</strong>
              <span>Statements and ledgers on demand</span>
            </div>
          </div>
        </section>

        <section className="l-section" id="features">
          <div className="l-wrap">
            <div className="l-sec-head">
              <span className="eyebrow">What is inside</span>
              <h2 className="l-h2">
                Everything you need to know what you own.
                <br />
                <em>Nothing you do not.</em>
              </h2>
              <p>
                Built around one job: keep a clean, accurate record of your
                mutual fund investments and show its value without noise.
              </p>
            </div>
            <div className="l-features">
              {FEATURES.map((feature) => (
                <article className="l-feature" key={feature.no}>
                  <span className="l-feature-no">{feature.no}</span>
                  <h3>{feature.title}</h3>
                  <p>{feature.body}</p>
                  <span className="l-feature-tag">{feature.tag}</span>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="l-section tint" id="how">
          <div className="l-wrap">
            <div className="l-sec-head">
              <span className="eyebrow">How it works</span>
              <h2 className="l-h2">
                Three steps. <em>Then it just runs.</em>
              </h2>
              <p>
                No manual uploads, no spreadsheets to update. Your ledger stays
                current as statements arrive.
              </p>
            </div>
            <div className="l-steps">
              {STEPS.map((step) => (
                <article className="l-step" key={step.no}>
                  <div className="l-step-no">{step.no}</div>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="l-band">
          <div className="l-wrap l-band-grid">
            <div>
              <span className="eyebrow" style={{ color: '#e9b28c' }}>
                Behind the numbers
              </span>
              <h2 className="l-h2">
                Precise where it matters.
                <br />
                <em>Quiet everywhere else.</em>
              </h2>
              <p className="l-lede">
                Registrar statements name funds in their own way. Fundmf reads
                the statement, finds the right AMFI scheme and keeps the exact
                plan and option — Direct or Regular, Growth or IDCW — so the
                NAV, the value and the return all belong to the fund you
                actually hold.
              </p>
              <div className="l-trust">
                <span>
                  <b>✓</b> Firebase Authentication
                </span>
                <span>
                  <b>✓</b> PAN-scoped data access
                </span>
                <span>
                  <b>✓</b> Same ledger on web and Android
                </span>
              </div>
            </div>
            <div className="l-band-panel">
              <div className="l-band-row">
                <div>
                  <strong>Scheme code conversion</strong>
                  <span>RTA code → AMFI code, verified by name</span>
                </div>
                <div className="l-band-val">→</div>
              </div>
              <div className="l-band-row">
                <div>
                  <strong>Live valuation</strong>
                  <span>Official AMFI daily NAV, cached 15 minutes</span>
                </div>
                <div className="l-band-val">NAV</div>
              </div>
              <div className="l-band-row">
                <div>
                  <strong>Trailing returns</strong>
                  <span>1Y · 3Y · 5Y · since inception</span>
                </div>
                <div className="l-band-val">CAGR</div>
              </div>
              <div className="l-band-row">
                <div>
                  <strong>Scheme history</strong>
                  <span>Five years of end-of-day NAV</span>
                </div>
                <div className="l-band-val">5Y</div>
              </div>
            </div>
          </div>
        </section>

        <section className="l-section">
          <div className="l-wrap">
            <div className="l-sec-head" style={{ marginLeft: 'auto', marginRight: 'auto', textAlign: 'center' }}>
              <span className="eyebrow plain">Good to know</span>
              <h2 className="l-h2">
                Quick <em>answers.</em>
              </h2>
            </div>
            <div className="l-faq">
              {QUESTIONS.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="l-wrap" style={{ paddingBottom: 8 }}>
          <div className="l-cta-band">
            <div>
              <h2 className="l-h2">
                Ready for a clearer view?
              </h2>
              <p>Sign in with your provisioned email, or create an account to get started.</p>
            </div>
            <div className="row wrap">
              <Link className="btn btn-accent btn-lg" to="/login">
                Sign in
              </Link>
              <DownloadApkButton className="btn btn-outline btn-lg" label="Download Android app" />
            </div>
          </div>
        </section>

        <section className="l-wrap">
          <div className="l-author">
            <div className="l-author-id">
              <div className="avatar l-author-avatar">HK</div>
              <div>
                <div className="serif" style={{ fontSize: 19 }}>
                  Built by Harshit Kumar
                </div>
                <p>
                  Fundmf is an independent project built to make tracking
                  mutual fund investments simple and transparent.
                </p>
              </div>
            </div>
            <div className="row wrap">
              <a
                className="btn btn-outline btn-sm"
                href="https://github.com/harshit2k9/fundmf"
                target="_blank"
                rel="noreferrer"
              >
                GitHub
              </a>
              <a
                className="btn btn-outline btn-sm"
                href="https://www.linkedin.com/in/harshit-hustle-code/"
                target="_blank"
                rel="noreferrer"
              >
                LinkedIn
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="l-footer">
        <div className="l-wrap l-footer-inner">
          <Brand size={28} />
          <span className="tiny muted">{RISK_DISCLAIMER_TEXT}</span>
          <div className="l-footer-links">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#questions">Questions</a>
            <Link to="/login">Sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
