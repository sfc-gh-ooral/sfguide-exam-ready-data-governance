'use client';

// Shared UI pieces: exhibit sheets, KPI tiles, status pills, source badges, skeletons, the detail
// drawer (portaled to <body>), a sortable-table hook, and a tiny markdown renderer for AI output.
import { AlertTriangle, ArrowDown, ArrowUp, ArrowUpDown, Database, FlaskConical, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Source } from '@/lib/types';

export function Sheet({ title, exhibit, right, children, className = '', pad = true, id }: { title?: ReactNode; exhibit?: string; right?: ReactNode; children: ReactNode; className?: string; pad?: boolean; id?: string }) {
  return (
    <section className={`sheet ${className}`} id={id}>
      {(title || right) && (
        <div className="sheet-head">
          <div className="min-w-0">{exhibit && <div className="exhibit mb-0.5">{exhibit}</div>}{title && <h2 className="sheet-title">{title}</h2>}</div>
          {right && <div className="flex items-center gap-2 flex-wrap">{right}</div>}
        </div>
      )}
      <div className={pad ? 'p-4' : 'pt-3'}>{children}</div>
    </section>
  );
}

export function PageHeader({ exhibit, title, sub, right }: { exhibit: string; title: string; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 flex-wrap mb-5">
      <div className="min-w-0">
        <div className="exhibit mb-1">{exhibit}</div>
        <h1 className="serif text-[26px] sm:text-[30px] font-semibold leading-tight">{title}</h1>
        {sub && <p className="text-[14px] text-2 mt-1.5 max-w-3xl leading-relaxed">{sub}</p>}
      </div>
      {right && <div className="flex items-center gap-2 flex-wrap">{right}</div>}
    </div>
  );
}

export function Kpi({ label, value, sub, tone, bar }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'pass' | 'fail' | 'warn'; bar?: number }) {
  const color = tone ? `var(--${tone})` : 'var(--ink)';
  return (
    <div className="sheet p-4 flex flex-col gap-1.5">
      <div className="eyebrow">{label}</div>
      <div className="serif text-[30px] font-semibold leading-none mono" style={{ color }}>{value}</div>
      {bar != null && (
        <div className="h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--sheet-2)' }} aria-hidden>
          <div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, bar))}%`, background: color }} />
        </div>
      )}
      {sub && <div className="text-[12.5px] text-2 leading-snug">{sub}</div>}
    </div>
  );
}

export function Status({ status }: { status: string }) {
  const cls = /protected|met|matches|pass|on time/i.test(status) && !/unprotected/i.test(status) ? 'pill-pass'
    : /unprotected|violated|over-granted|fail|late/i.test(status) ? 'pill-fail' : /review/i.test(status) ? 'pill-warn' : 'pill-plain';
  return <span className={`pill ${cls}`}>{status}</span>;
}

/** Where a result came from: Live (with the role and measured latency) or the bundled sample. */
export function SourceBadge({ s, what }: { s?: Source; what?: string }) {
  if (!s) return null;
  if (s.source === 'snowflake') return (
    <span className="pill pill-pass" title={`Ran in Snowflake as ${s.role ?? ''}`}>
      <Database className="w-3 h-3" aria-hidden />{what ? `${what} · ` : ''}Live{s.latencyMs != null ? ` · ${(s.latencyMs / 1000).toFixed(1)} s` : ''}
    </span>
  );
  return <span className="pill pill-plain" title="Bundled synthetic data captured from a live run"><FlaskConical className="w-3 h-3" aria-hidden />{what ? `${what} · ` : ''}Sample data</span>;
}

/** The capability behind a component, shown on the component. */
export function Powered({ children }: { children: ReactNode }) {
  return <span className="pill pill-plain"><span className="muted">Powered by</span> {children}</span>;
}

export function ErrorBox({ error }: { error: string }) {
  return (
    <div className="sheet p-4 flex gap-3 items-start" role="alert" style={{ borderColor: 'color-mix(in srgb, var(--fail) 45%, var(--rule))' }}>
      <AlertTriangle className="w-5 h-5 shrink-0" style={{ color: 'var(--fail)' }} aria-hidden />
      <div className="min-w-0"><div className="font-semibold">The request failed</div><div className="text-sm text-2 mt-0.5 break-words">{error}</div>
        <div className="text-xs muted mt-1">Live mode never falls back to sample data. Check the connection in .env.local, or switch to Sample.</div></div>
    </div>
  );
}

export const Skeleton = ({ className = '' }: { className?: string }) => <div className={`skeleton ${className}`} aria-hidden />;
export function PageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-16 w-2/3" />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-72" />
    </div>
  );
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', k); };
  }, [open, onClose]);
  if (!open || !mounted) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex justify-end" style={{ background: 'rgba(14,17,22,.45)' }} onClick={onClose}>
      <aside role="dialog" aria-modal="true" className="h-full w-full max-w-[560px] overflow-y-auto fade-up" style={{ background: 'var(--paper)', borderLeft: '1px solid var(--rule)', color: 'var(--ink)' }}
        onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 px-5 py-4 border-b" style={{ background: 'var(--sheet)', borderColor: 'var(--rule)' }}>
          <div className="min-w-0">{title}</div>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">{children}</div>
      </aside>
    </div>, document.body);
}

type Dir = 'asc' | 'desc';
export function useSort<T>(rows: T[], initial: keyof T, dir: Dir = 'asc') {
  const [key, setKey] = useState<keyof T>(initial);
  const [d, setD] = useState<Dir>(dir);
  const sorted = useMemo(() => [...rows].sort((a, b) => {
    const x = a[key] as unknown, y = b[key] as unknown;
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''));
    return d === 'asc' ? c : -c;
  }), [rows, key, d]);
  const Th = ({ k, children, right }: { k: keyof T; children: ReactNode; right?: boolean }) => (
    <th className={right ? 'text-right' : ''} aria-sort={key === k ? (d === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button onClick={() => { if (key === k) setD(d === 'asc' ? 'desc' : 'asc'); else { setKey(k); setD('asc'); } }}>
        {children}{key === k ? (d === 'asc' ? <ArrowUp className="w-3 h-3" aria-hidden /> : <ArrowDown className="w-3 h-3" aria-hidden />) : <ArrowUpDown className="w-3 h-3 opacity-50" aria-hidden />}
      </button>
    </th>
  );
  return { sorted, Th };
}

/** Minimal markdown: ## headings, bullet and numbered lists, **bold**, `code`. React escapes the text. */
export function Markdown({ text }: { text: string }) {
  const inline = (s: string, k: string): ReactNode[] => s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((p, i) =>
    p.startsWith('**') ? <strong key={`${k}${i}`}>{p.slice(2, -2)}</strong> : p.startsWith('`') ? <code key={`${k}${i}`}>{p.slice(1, -1)}</code> : <span key={`${k}${i}`}>{p}</span>);
  const blocks: ReactNode[] = [];
  let list: { type: 'ul' | 'ol'; items: string[] } | null = null;
  const flush = () => { if (list) { const L = list.type; blocks.push(<L key={blocks.length}>{list.items.map((t, i) => <li key={i}>{inline(t, `l${blocks.length}-${i}`)}</li>)}</L>); list = null; } };
  for (const raw of text.split('\n')) {
    const line = raw.trimEnd();
    const ul = line.match(/^\s*[-*]\s+(.*)/), ol = line.match(/^\s*\d+[.)]\s+(.*)/);
    if (ul || ol) { const t = ul ? 'ul' : 'ol'; if (!list || list.type !== t) { flush(); list = { type: t, items: [] }; } list.items.push((ul ?? ol)![1]); continue; }
    flush();
    if (/^#{1,3}\s/.test(line)) blocks.push(<h2 key={blocks.length}>{line.replace(/^#+\s*/, '')}</h2>);
    else if (line.trim()) blocks.push(<p key={blocks.length}>{inline(line, `p${blocks.length}`)}</p>);
  }
  flush();
  return <div className="md text-[14px]">{blocks}</div>;
}

export const fmtMoney = (n: number) => `$${(n / 1e6).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}M`;
export const fmtTs = (t: string) => t.replace('T', ' ').slice(0, 16);
export const short = (role: string) => role.replace(/^EGOV_/, '').replace(/_ROLE$/, '').replaceAll('_', ' ');
