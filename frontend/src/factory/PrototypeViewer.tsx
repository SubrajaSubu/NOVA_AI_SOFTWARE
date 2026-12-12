import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import './prototype.css';

type PItem = { label: string; value: string; target: string; image?: string; icon?: string };
type PField = { label: string; kind: string; placeholder: string; options: string[] };
type PComponent = {
  type: string;
  title: string;
  text: string;
  items: PItem[];
  columns: string[];
  rows: string[][];
  fields: PField[];
  target: string;
  image?: string;
};
type PScreen = { id: string; title: string; description: string; components: PComponent[] };
type Theme = {
  primary: string; background: string; surface: string; text: string; muted: string; radius: number;
  gradient?: string; font_family?: string; dark?: boolean; style?: string; motion?: 'none' | 'subtle' | 'rich';
};
type Prototype = { app_name: string; theme: Theme; navigation: { label: string; target: string }[]; start_screen: string; screens: PScreen[] };

const DEVICES = {
  Phone: { width: 390, height: 780 },
  Tablet: { width: 820, height: 1000 },
  Desktop: { width: 1180, height: 760 },
} as const;
type Device = keyof typeof DEVICES;

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function defaultDevice(platforms: string[]): Device {
  if (platforms.includes('Web') || platforms.includes('Desktop')) return 'Desktop';
  if (platforms.includes('Tablet')) return 'Tablet';
  return 'Phone';
}

/** Light colours need dark text on top of them (e.g. neon cyan buttons). */
function onColor(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.6 ? '#0b0f1a' : '#ffffff';
}

/**
 * Image placeholder. NOVA does not load stock photos from third-party sites (that would send the screen's photo
 * subjects to them): a themed gradient tile with the subject as its accessible label stands in for the image.
 */
function Photo({ subject, icon, className = '' }: { subject: string; w: number; h: number; icon?: string; className?: string }) {
  return (
    <div className={`p-photo p-photo-fallback ${className}`} role="img" aria-label={subject} title={subject}>
      <span>{icon || '✨'}</span>
    </div>
  );
}

function CountUp({ value, animate }: { value: string; animate: boolean }) {
  const target = Number(value.replace(/[^0-9.]/g, ''));
  const numeric = value.trim() !== '' && !Number.isNaN(target) && /^[\d.,\s]+$/.test(value.trim());
  const [shown, setShown] = useState(numeric && animate ? 0 : target);
  useEffect(() => {
    if (!numeric || !animate || reducedMotion()) { setShown(target); return; }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 900);
      setShown(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, animate]); // eslint-disable-line react-hooks/exhaustive-deps
  return <>{numeric ? shown.toLocaleString() : value}</>;
}

/** 6-box one-time-code entry: auto-advance, backspace, paste, resend countdown. Any 6 digits pass; 000000 shows the error state. */
function OtpEntry({ c, go, email }: { c: PComponent; go: (target: string) => void; email: string }) {
  const [digits, setDigits] = useState<string[]>(() => Array(6).fill(''));
  const [wait, setWait] = useState(30);
  const [error, setError] = useState('');
  const [shake, setShake] = useState(0);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const code = digits.join('');

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  function setAt(i: number, value: string) {
    const clean = value.replace(/\D/g, '');
    setError('');
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6).split('');
      setDigits(Array.from({ length: 6 }, (_, k) => pasted[k] ?? ''));
      refs.current[Math.min(pasted.length, 5)]?.focus();
      return;
    }
    setDigits((d) => d.map((x, k) => (k === i ? clean : x)));
    if (clean && i < 5) refs.current[i + 1]?.focus();
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (code === '000000') {
      setError('That code is not right. 4 attempts left.');
      setShake((n) => n + 1);
      setDigits(Array(6).fill(''));
      refs.current[0]?.focus();
      return;
    }
    if (c.target) go(c.target);
  }

  return (
    <form className="p-card p-otp" onSubmit={submit} aria-label="Enter code">
      <h3>{c.title || 'Check your email'}</h3>
      <p className="p-muted">
        {c.text || 'Enter the 6-digit code we sent you.'}
        {email && <> Sent to <b>{email}</b>.</>}
      </p>
      <div key={shake} className={`p-otp-boxes ${shake ? 'shake' : ''}`} role="group" aria-label="6-digit code">
        {digits.map((d, i) => (
          <input
            key={i}
            ref={(el) => { refs.current[i] = el; }}
            value={d}
            inputMode="numeric"
            autoComplete={i === 0 ? 'one-time-code' : 'off'}
            aria-label={`Digit ${i + 1}`}
            className={d ? 'filled' : ''}
            onChange={(e) => setAt(i, e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Backspace' && !digits[i] && i > 0) refs.current[i - 1]?.focus(); }}
            onFocus={(e) => e.target.select()}
          />
        ))}
      </div>
      {error && <p className="p-error" role="alert">{error}</p>}
      <button type="submit" className="p-btn primary" disabled={code.length < 6}>Verify &amp; sign in</button>
      <div className="p-otp-links">
        <button type="button" className="p-link" disabled={wait > 0} onClick={() => setWait(30)}>
          {wait > 0 ? `Resend code in 0:${String(wait).padStart(2, '0')}` : 'Resend code'}
        </button>
        {c.items.map((it, i) => (
          <button key={i} type="button" className="p-link" onClick={() => it.target && go(it.target)}>{it.label}</button>
        ))}
      </div>
      <p className="p-hint">Prototype: any 6 digits sign you in. 000000 shows the wrong-code message.</p>
    </form>
  );
}

type Ctx = { email: string; setEmail: (email: string) => void };

function Comp({ c, go, rich, photos, ctx }: { c: PComponent; go: (target: string) => void; rich: boolean; photos: boolean; ctx: Ctx }) {
  const click = (target: string) => (target ? () => go(target) : undefined);
  switch (c.type) {
    case 'otp':
      return <OtpEntry c={c} go={go} email={ctx.email} />;
    case 'hero':
      return (
        <div className="p-hero">
          <div className="p-hero-text">
            <h2>{c.title}</h2>
            {c.text && <p>{c.text}</p>}
            {c.items.length > 0 && (
              <div className="p-buttons">
                {c.items.map((it, i) => (
                  <button key={i} className="p-btn on-gradient" onClick={click(it.target)}>{it.icon} {it.label}</button>
                ))}
              </div>
            )}
          </div>
          {c.image && photos && <Photo subject={c.image} w={640} h={420} className="p-hero-photo" />}
          <span className="p-blob one" aria-hidden="true" />
          <span className="p-blob two" aria-hidden="true" />
        </div>
      );
    case 'header':
      return (
        <div className="p-header">
          <h2>{c.title}</h2>
          {c.text && <p>{c.text}</p>}
        </div>
      );
    case 'text':
      return <p className="p-text">{c.text}</p>;
    case 'stats':
      return (
        <div className="p-stats">
          {c.items.map((it, i) => (
            <button key={i} className="p-card p-stat p-lift" style={{ '--i': i } as CSSProperties} onClick={click(it.target)} disabled={!it.target}>
              {it.icon && <span className="p-icon">{it.icon}</span>}
              <span className="p-stat-label">{it.label}</span>
              <strong><CountUp value={it.value} animate={rich} /></strong>
            </button>
          ))}
        </div>
      );
    case 'table':
      return (
        <div className="p-card p-table">
          {c.title && <h3>{c.title}</h3>}
          <table>
            <thead>
              <tr>{c.columns.map((col, i) => <th key={i}>{col}</th>)}</tr>
            </thead>
            <tbody>
              {c.rows.map((r, i) => (
                <tr key={i} onClick={click(c.target)} className={c.target ? 'clickable' : ''} style={{ '--i': i } as CSSProperties}>
                  {r.map((cell, j) => <td key={j}>{j === r.length - 1 && /open|progress|done|approved|pending/i.test(cell) ? <span className="p-pill">{cell}</span> : cell}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'list':
      return (
        <div className="p-card">
          {c.title && <h3>{c.title}</h3>}
          <ul className="p-list">
            {c.items.map((it, i) => (
              <li key={i} onClick={click(it.target)} className={it.target ? 'clickable' : ''} style={{ '--i': i } as CSSProperties}>
                <span>{it.icon && <span className="p-icon small">{it.icon}</span>}{it.label}</span>
                <span className="p-muted">{it.value}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    case 'gallery':
      return (
        <div>
          {c.title && <h3 className="p-section-title">{c.title}</h3>}
          <div className="p-gallery">
            {c.items.map((it, i) => (
              <button key={i} className="p-tile p-lift" style={{ '--i': i } as CSSProperties} onClick={click(it.target)}>
                {photos && it.image ? <Photo subject={it.image} w={480} h={320} icon={it.icon} /> : <div className="p-photo p-photo-fallback"><span>{it.icon || '✨'}</span></div>}
                <span className="p-tile-label">{it.icon} {it.label}</span>
              </button>
            ))}
          </div>
        </div>
      );
    case 'form':
      return (
        <form className="p-card p-form" onSubmit={(e) => {
          e.preventDefault();
          const email = new FormData(e.currentTarget).get('email');
          if (typeof email === 'string' && email.trim()) ctx.setEmail(email.trim());
          if (c.target) go(c.target);
        }}>
          {c.title && <h3>{c.title}</h3>}
          {c.fields.map((f, i) => (
            <label key={i} className={f.kind === 'checkbox' ? 'p-check' : ''}>
              <span>{f.label}</span>
              {f.kind === 'textarea' ? (
                <textarea placeholder={f.placeholder} rows={3} />
              ) : f.kind === 'select' ? (
                <select>{(f.options.length ? f.options : ['Option 1', 'Option 2']).map((o) => <option key={o}>{o}</option>)}</select>
              ) : f.kind === 'checkbox' ? (
                <span className="p-switch"><input type="checkbox" defaultChecked /><span /></span>
              ) : (
                <input type={f.kind} placeholder={f.placeholder} name={f.kind === 'email' ? 'email' : undefined}
                  defaultValue={f.kind === 'email' ? ctx.email : undefined} />
              )}
            </label>
          ))}
          <button type="submit" className="p-btn primary">{c.text && c.text.length <= 30 ? c.text : 'Continue'}</button>
        </form>
      );
    case 'buttons':
      return (
        <div className="p-buttons">
          {c.items.map((it, i) => (
            <button key={i} className={`p-btn ${it.value === 'secondary' ? 'secondary' : 'primary'}`} onClick={click(it.target)}>
              {it.icon} {it.label}
            </button>
          ))}
        </div>
      );
    case 'card':
      return (
        <div className={`p-card p-image-card ${c.target ? 'clickable p-lift' : ''}`} onClick={click(c.target)}>
          {c.image && photos && <Photo subject={c.image} w={720} h={300} />}
          <div className="p-card-body">
            <h3>{c.title}</h3>
            <p>{c.text}</p>
          </div>
        </div>
      );
    case 'chart':
      return (
        <div className="p-card">
          <h3>{c.title}</h3>
          <div className="p-chart" role="img" aria-label={c.text}>
            {[40, 65, 50, 80, 55, 90, 70].map((h, i) => (
              <span key={i} style={{ height: `${h}%`, '--i': i } as CSSProperties} />
            ))}
          </div>
          <div className="p-chart-axis">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => <span key={d}>{d}</span>)}</div>
        </div>
      );
    case 'image':
      return photos && (c.image || c.title)
        ? <div className="p-card p-image-card"><Photo subject={c.image || c.title} w={720} h={300} /></div>
        : <div className="p-card p-photo p-photo-fallback"><span>🖼️</span></div>;
    default:
      return null;
  }
}

type Edge = { to: string; label: string };

/** Screens that come before the app itself (sign-in, code entry): no menu is shown on them. */
const isAuthScreen = (proto: Prototype, s: PScreen) => s.id === proto.start_screen || s.components.some((c) => c.type === 'otp');

/** Builds the screen-to-screen flow from every clickable target, then orders screens into steps from the start screen. */
function buildFlow(proto: Prototype) {
  const ids = new Set(proto.screens.map((s) => s.id));
  const edges = new Map<string, Edge[]>();
  for (const s of proto.screens) {
    const out: Edge[] = [];
    const add = (to: string, label: string) => {
      if (to && ids.has(to) && to !== s.id && !out.some((e) => e.to === to)) out.push({ to, label });
    };
    for (const c of s.components) {
      const label = c.type === 'form' ? (c.text && c.text.length <= 30 ? c.text : 'Submit') : c.type === 'otp' ? 'Correct code'
        : c.type === 'table' ? 'Open a row' : c.title || 'Open';
      add(c.target, label);
      c.items.forEach((it) => add(it.target, it.label.replace(/^[^\p{L}\p{N}+]+/u, '')));
    }
    edges.set(s.id, out);
  }
  // The menu is available on every app screen; draw it from the first menu entry (usually the dashboard).
  const hub = proto.navigation[0]?.target;
  if (hub && edges.has(hub)) {
    const out = edges.get(hub)!;
    proto.navigation.forEach((n) => {
      if (n.target !== hub && ids.has(n.target) && !out.some((e) => e.to === n.target)) out.push({ to: n.target, label: 'Menu' });
    });
  }
  const depth = new Map<string, number>();
  const start = ids.has(proto.start_screen) ? proto.start_screen : proto.screens[0]?.id;
  if (start) {
    depth.set(start, 0);
    const queue = [start];
    while (queue.length) {
      const id = queue.shift()!;
      for (const e of edges.get(id) ?? []) {
        if (!depth.has(e.to)) {
          depth.set(e.to, depth.get(id)! + 1);
          queue.push(e.to);
        }
      }
    }
  }
  const levels: PScreen[][] = [];
  for (const s of proto.screens) {
    if (!depth.has(s.id)) continue;
    (levels[depth.get(s.id)!] ??= []).push(s);
  }
  const orphans = proto.screens.filter((s) => !depth.has(s.id));
  return { edges, levels: levels.filter(Boolean), orphans, order: [...levels.flat(), ...orphans] };
}

/** A tiny wireframe of a screen, drawn from its components. */
function MiniScreen({ screen }: { screen: PScreen }) {
  return (
    <span className="mini" aria-hidden="true">
      {screen.components.slice(0, 5).map((c, i) => {
        if (c.type === 'otp') return <span key={i} className="mini-otp">{Array.from({ length: 6 }, (_, k) => <i key={k} />)}</span>;
        if (c.type === 'stats') return <span key={i} className="mini-stats"><i /><i /><i /></span>;
        if (c.type === 'gallery') return <span key={i} className="mini-stats"><i className="img" /><i className="img" /><i className="img" /></span>;
        if (c.type === 'form') return <span key={i} className="mini-form">{c.fields.slice(0, 3).map((_, k) => <i key={k} />)}<b /></span>;
        return <span key={i} className={`mini-${c.type}`} />;
      })}
    </span>
  );
}

function FlowMap({ proto, flow, current, open }: { proto: Prototype; flow: ReturnType<typeof buildFlow>; current: string; open: (id: string) => void }) {
  const title = (id: string) => proto.screens.find((s) => s.id === id)?.title ?? id;
  const columns = [...flow.levels, ...(flow.orphans.length ? [flow.orphans] : [])];
  return (
    <div className="flow-map" role="list" aria-label="Screen flow">
      {columns.map((col, i) => {
        const orphan = i === flow.levels.length;
        const auth = !orphan && col.every((s) => isAuthScreen(proto, s));
        return (
          <div key={i} className="flow-lane">
            {i > 0 && <span className="flow-arrow" aria-hidden="true">→</span>}
            <div className="flow-col" role="listitem" style={{ '--i': i } as CSSProperties}>
              <div className={`flow-step ${auth ? 'auth' : ''}`}>
                {orphan ? 'Not linked yet' : <>Step {i + 1}{auth ? ' · 🔐 Sign-in' : i === flow.levels.findIndex((l) => !l.every((s) => isAuthScreen(proto, s))) ? ' · App' : ''}</>}
              </div>
              {col.map((s) => {
                const out = flow.edges.get(s.id) ?? [];
                return (
                  <button key={s.id} className={`flow-node ${s.id === current ? 'on' : ''} ${isAuthScreen(proto, s) ? 'auth' : ''}`} onClick={() => open(s.id)}>
                    <MiniScreen screen={s} />
                    <b>{s.title}</b>
                    {s.description && <small>{s.description}</small>}
                    {out.length > 0 && (
                      <ul className="flow-out">
                        {out.slice(0, 4).map((e) => <li key={e.to}><span>{e.label}</span> → {title(e.to)}</li>)}
                        {out.length > 4 && <li className="muted">+{out.length - 4} more</li>}
                      </ul>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export type { Prototype };

export default function PrototypeViewer({ proto, versionKey, platforms, imagery }: { proto: Prototype; versionKey: string; platforms: string[]; imagery?: string }) {
  const [screenId, setScreenId] = useState('');
  const [trail, setTrail] = useState<string[]>([]);
  const [mode, setMode] = useState<'click' | 'flow'>('click');
  const [email, setEmail] = useState('');
  const [device, setDevice] = useState<Device>(defaultDevice(platforms));
  const [motionOverride, setMotionOverride] = useState<'' | 'none' | 'subtle' | 'rich'>('');
  const flow = useMemo(() => (proto ? buildFlow(proto) : null), [proto]);

  const restart = () => {
    if (!proto) return;
    setScreenId(proto.start_screen);
    setTrail([proto.start_screen]);
    setEmail('');
  };
  useEffect(restart, [versionKey]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!flow) return null;
  const screen = proto.screens.find((s) => s.id === screenId) ?? proto.screens[0];
  const go = (id: string) => {
    setScreenId(id);
    setTrail((t) => (t[t.length - 1] === id ? t : [...t, id].slice(-12)));
  };
  const back = () => {
    if (trail.length < 2) return;
    setScreenId(trail[trail.length - 2]);
    setTrail(trail.slice(0, -1));
  };
  const stepIndex = flow.order.findIndex((s) => s.id === screen?.id);
  const title = (id: string) => proto.screens.find((s) => s.id === id)?.title ?? id;
  const t = proto.theme;
  const motion = motionOverride || t.motion || 'subtle';
  const photos = imagery ? imagery === 'photos' : true;
  const style = {
    '--p-primary': t.primary,
    '--p-on-primary': onColor(t.primary),
    '--p-bg': t.background,
    '--p-surface': t.surface,
    '--p-text': t.text,
    '--p-muted': t.muted,
    '--p-radius': `${t.radius}px`,
    '--p-gradient': t.gradient || `linear-gradient(135deg, ${t.primary}, ${t.primary})`,
    '--p-line': t.dark ? 'rgba(255,255,255,.08)' : '#e8eaf0',
    fontFamily: t.font_family || undefined,
    width: DEVICES[device].width,
    height: DEVICES[device].height,
  } as CSSProperties;
  const compact = device === 'Phone';
  const showNav = screen && !isAuthScreen(proto, screen) && proto.navigation.length > 0;

  return (
    <div className="proto-viewer">
      <div className="artifact-bar">
        <div className="segmented" role="group" aria-label="View">
          <button className={mode === 'click' ? 'on' : ''} onClick={() => setMode('click')}>▶ Clickable</button>
          <button className={mode === 'flow' ? 'on' : ''} onClick={() => setMode('flow')}>🗺 Screen flow</button>
        </div>
        {mode === 'click' && (
          <>
            <div className="segmented" role="group" aria-label="Device">
              {(Object.keys(DEVICES) as Device[]).map((d) => (
                <button key={d} className={d === device ? 'on' : ''} onClick={() => setDevice(d)}>{d}</button>
              ))}
            </div>
            <label className="inline-field">
              Motion
              <select value={motionOverride} onChange={(e) => setMotionOverride(e.target.value as typeof motionOverride)}>
                <option value="">As designed ({t.motion || 'subtle'})</option>
                <option value="none">None</option>
                <option value="subtle">Subtle</option>
                <option value="rich">Rich</option>
              </select>
            </label>
          </>
        )}
      </div>

      {mode === 'flow' ? (
        <>
          <p className="muted small">
            Every screen and where it leads, step by step from sign-in. Click a screen to open it in the clickable prototype.
          </p>
          <FlowMap proto={proto} flow={flow} current={screen?.id ?? ''} open={(id) => { go(id); setMode('click'); }} />
        </>
      ) : (
        <>
          <div className="step-bar">
            <button className="ghost" onClick={() => stepIndex > 0 && go(flow.order[stepIndex - 1].id)} disabled={stepIndex <= 0}>‹ Previous screen</button>
            <label className="inline-field">
              <span>Screen {stepIndex + 1} of {flow.order.length}</span>
              <select value={screen?.id} onChange={(e) => go(e.target.value)}>
                {flow.order.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}</option>)}
              </select>
            </label>
            <button className="ghost" onClick={() => stepIndex < flow.order.length - 1 && go(flow.order[stepIndex + 1].id)}
              disabled={stepIndex >= flow.order.length - 1}>Next screen ›</button>
          </div>
          <nav className="trail" aria-label="Your path">
            <span className="muted small">Your path:</span>
            {trail.map((id, i) => (
              <span key={`${id}-${i}`} className={i === trail.length - 1 ? 'here' : ''}>{i > 0 && <span className="sep">›</span>}{title(id)}</span>
            ))}
            <span className="trail-actions">
              <button className="ghost small" onClick={back} disabled={trail.length < 2}>← Back</button>
              <button className="ghost small" onClick={restart}>↺ Restart from sign-in</button>
            </span>
          </nav>
          <p className="muted small">
            Clickable prototype with sample data. Click buttons, cards, rows and forms to move between screens.
            {photos && ' Images are shown as placeholders; add licensed images before release.'}
          </p>
          <div className="proto-stage">
            <div className={`device ${device.toLowerCase()}`} style={style}>
              <div className={`p-app motion-${motion} style-${t.style || 'modern-gradient'} ${t.dark ? 'p-dark' : ''} ${compact ? 'compact' : ''}`}>
                {showNav && (
                  <nav className="p-nav">
                    {!compact && <div className="p-brand">{proto.app_name}</div>}
                    {proto.navigation.map((n) => (
                      <button key={n.target} className={n.target === screen.id ? 'on' : ''} onClick={() => go(n.target)}>{n.label}</button>
                    ))}
                  </nav>
                )}
                <div className={`p-screen ${screen && isAuthScreen(proto, screen) ? 'p-auth' : ''}`} key={`${screen?.id}-${motion}`}>
                  {screen?.components.map((c, i) => (
                    <div key={i} className="p-block" style={{ '--i': i } as CSSProperties}>
                      <Comp c={c} go={go} rich={motion === 'rich'} photos={photos} ctx={{ email, setEmail }} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
