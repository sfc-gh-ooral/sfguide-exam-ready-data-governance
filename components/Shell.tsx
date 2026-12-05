'use client';

// App frame: slate header band with the logo and Sample/Live switch, folder tabs for the four
// screens, and an exam-file strip listing the open findings (each links to its evidence).
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { FileSearch, Fingerprint, GitBranch, Moon, ShieldCheck, Sun, Users } from 'lucide-react';
import { Logo } from './Logo';
import { ModeChip } from './ModeChip';
import { getOverview, onOverviewChange } from '@/lib/overview-cache';
import type { Overview } from '@/lib/types';

const TABS = [
  { href: '/', label: 'Inventory', num: 'A', icon: Fingerprint },
  { href: '/access', label: 'Who sees what', num: 'B', icon: Users },
  { href: '/lineage', label: 'Lineage', num: 'C', icon: GitBranch },
  { href: '/evidence', label: 'Evidence pack', num: 'D', icon: FileSearch },
];

// Copies each header label onto its cells so tables can stack as cards below md.
function useStackLabels() {
  useEffect(() => {
    const label = () => document.querySelectorAll('table.tbl').forEach((t) => {
      const heads = Array.from(t.querySelectorAll('thead th')).map((h) => h.textContent?.trim() ?? '');
      t.querySelectorAll('tbody tr').forEach((tr) => Array.from(tr.children).forEach((td, i) => {
        if (heads[i] && td.getAttribute('data-label') !== heads[i]) td.setAttribute('data-label', heads[i]);
      }));
    });
    label();
    const mo = new MutationObserver(label);
    mo.observe(document.body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, []);
}

function ThemeToggle() {
  const [dark, setDark] = useState(false);
  useEffect(() => { setDark(document.documentElement.dataset.theme === 'dark'); }, []);
  const flip = () => {
    const next = !dark; setDark(next);
    document.documentElement.dataset.theme = next ? 'dark' : 'light';
    try { localStorage.setItem('egov-theme', next ? 'dark' : 'light'); } catch { /* private mode */ }
  };
  return (
    <button onClick={flip} className="h-8 w-8 inline-flex items-center justify-center rounded-md" style={{ color: 'var(--on-slate-2)', border: '1px solid color-mix(in srgb, var(--on-slate) 18%, transparent)' }}
      aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} title="Theme">
      {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );
}

function FindingsStrip() {
  const [o, setO] = useState<Overview>();
  useEffect(() => {
    const load = () => { getOverview().then(setO, () => setO(undefined)); };
    load();
    return onOverviewChange(load);
  }, []);
  return (
    <div className="border-b" style={{ borderColor: 'var(--rule)', background: 'var(--sheet)' }}>
      <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-2 flex items-center gap-3 overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
        <span className="eyebrow shrink-0">Exam file</span>
        {o ? (
          <>
            <span className="text-[12.5px] shrink-0"><b>{o.bank}</b> <span className="muted">· as of</span> <span className="mono">{o.asOf}</span></span>
            <span className="shrink-0 h-4 w-px" style={{ background: 'var(--rule)' }} aria-hidden />
            {o.findings.length === 0 ? <span className="pill pill-pass shrink-0"><ShieldCheck className="w-3 h-3" />No open findings</span> : (
              <>
                <span className="text-[12.5px] shrink-0 font-semibold" style={{ color: 'var(--fail)' }}>{o.findings.length} open findings</span>
                {o.findings.map((f) => (
                  <Link key={f.id} href={f.href} className="pill pill-plain shrink-0 hover:underline" title={f.title}>
                    <span className="mono" style={{ color: 'var(--copper)' }}>{f.story}</span>{f.story === 1 ? 'Unprotected column' : f.story === 2 ? 'Over-granted role' : f.story === 3 ? 'Null spike in a filing' : 'Stale feed at filing'}
                  </Link>
                ))}
              </>
            )}
          </>
        ) : <span className="skeleton h-5 w-80" aria-hidden />}
      </div>
    </div>
  );
}

export default function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  useStackLabels();
  const active = (href: string) => (href === '/' ? path === '/' : path.startsWith(href));
  return (
    <div className="min-h-screen flex flex-col">
      <header style={{ background: 'var(--slate)', color: 'var(--on-slate)' }}>
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6">
          <div className="flex items-center justify-between gap-3 pt-3">
            <Link href="/" className="flex items-center gap-2.5 min-w-0 no-underline">
              <Logo />
              <span className="min-w-0">
                <span className="block serif font-semibold text-[16px] leading-tight truncate">Exam-Ready Data Governance</span>
                <span className="block text-[11px] leading-tight truncate" style={{ color: 'var(--on-slate-2)' }}>Synthetic data · Snowflake example</span>
              </span>
            </Link>
            <div className="flex items-center gap-2 shrink-0"><ModeChip /><ThemeToggle /></div>
          </div>
          <nav className="tabs mt-2" aria-label="Screens">
            {TABS.map(({ href, label, num, icon: Icon }) => (
              <Link key={href} href={href} className="tab" aria-current={active(href) ? 'page' : undefined}>
                <span className="num">{num}</span><Icon className="w-4 h-4" aria-hidden />{label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <FindingsStrip />
      <main className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-6 py-6 fade-up" key={path}>{children}</main>
      <footer className="border-t text-[12px] muted" style={{ borderColor: 'var(--rule)' }}>
        <div className="max-w-[1320px] mx-auto px-4 sm:px-6 py-4 flex flex-wrap gap-x-4 gap-y-1 justify-between">
          <span>Illustrative example on synthetic data. Not a regulatory opinion, legal advice, or an official Snowflake product.</span>
          <a className="underline" href="https://github.com/sfc-gh-ooral/sfguide-exam-ready-data-governance" target="_blank" rel="noreferrer">Source on GitHub</a>
        </div>
      </footer>
    </div>
  );
}
