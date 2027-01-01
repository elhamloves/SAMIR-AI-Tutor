// Judge demo mode, entry point and switch (competition judging only).
//
// THE SWITCH: JUDGE_DEMO_ENABLED below. Set it to false and:
//   - the site ignores ?demo=… and opens the normal student app,
//   - the header link disappears,
//   - the demo page is never downloaded (it is a separate lazy chunk).
// The bot has its own copy of the switch in supabase/functions/telegram-report/judge-demo/demo.ts.
// Removing the feature for good: set both switches to false, then delete this folder, the two
// imports and the two guarded blocks in src/app.jsx and in telegram-report/index.ts, and drop the
// judge_demo_sessions table.
import { lazy, Suspense } from 'react';

export const JUDGE_DEMO_ENABLED = true;

const JudgeDemoPage = lazy(() => import('./JudgeDemo.jsx'));

// Reads the entry from the address bar: ?demo=1 starts a fresh local session, ?demo=<token> adopts
// the session the bot created for that judge. Anything else is ignored, so a stray query string can
// never put a visitor into the demo.
export function judgeDemoParam(search = typeof window !== 'undefined' ? window.location.search : '') {
  if (!JUDGE_DEMO_ENABLED) return null;
  const params = new URLSearchParams(search);
  if (!params.has('demo')) return null;
  const v = String(params.get('demo') || '').trim();
  return /^[a-f0-9]{6,32}$/i.test(v) ? v : '';
}

export function isJudgeDemoEntry(search) {
  return judgeDemoParam(search) !== null;
}

export function JudgeDemoEntry({ search }) {
  const token = judgeDemoParam(search);
  if (token === null) return null;
  return (
    <Suspense fallback={<div style={{ minHeight: '100vh', background: '#020617' }} />}>
      <JudgeDemoPage initialToken={token} />
    </Suspense>
  );
}

// The discreet link in the site header. Styled inline so the demo's stylesheet stays in the demo's
// own chunk and the student's page downloads nothing extra.
export function JudgeDemoEntryLink({ lang }) {
  if (!JUDGE_DEMO_ENABLED) return null;
  const ar = lang === 'ar';
  // On a phone the header is already full: the badge keeps only its icon there.
  const narrow = typeof window !== 'undefined' && window.innerWidth < 520;
  return (
    <a
      href="/?demo=1"
      title={ar ? 'عرض تجريبي للجنة التحكيم' : 'Judge demo'}
      aria-label={ar ? 'عرض تجريبي للجنة التحكيم' : 'Judge demo'}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        height: 36,
        padding: narrow ? '0 7px' : '0 8px',
        borderRadius: 12,
        fontSize: 11,
        fontWeight: 700,
        color: '#fcd34d',
        border: '1px solid rgba(252,211,77,0.45)',
        background: 'rgba(252,211,77,0.10)',
        whiteSpace: 'nowrap',
        textDecoration: 'none'
      }}
    >
      <span aria-hidden="true">🎬</span>
      {narrow ? null : <span>{ar ? 'عرض تجريبي' : 'Demo'}</span>}
    </a>
  );
}
