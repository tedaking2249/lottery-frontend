import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import Announcement from './Announcement.jsx';

const PRESETS = [[1, 10], [1, 100], [1, 1000], [1, 10000]];
const COLORS = ['#ffc531', '#ff5d73', '#17b890', '#3fa7ff', '#a78bfa'];
const DRUM_TIME = 2400;

const when = (iso) => new Date(iso).toLocaleString();
const num = (n) => n.toLocaleString('en-US');
const dayStart = (day, add = 0) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + add);
  return d.toISOString();
};
const load = (key, fallback) => {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
};
const save = (key, value) => {
  try { localStorage.setItem(key, value); } catch { /* storage is optional */ }
};

let audio;
function beep(freq, delay = 0, length = 0.07) {
  audio ??= new AudioContext();
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  const start = audio.currentTime + delay;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.08, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + length);
}

// Decoration only. The winner is always chosen by the server.
function Drum({ spinning }) {
  return (
    <div className={spinning ? 'drum spinning' : 'drum'} aria-hidden="true">
      {Array.from({ length: 22 }, (_, i) => (
        <span key={i} className="orbit" style={{
          '--angle': `${i * 137.5}deg`,
          '--radius': `${12 + ((i * 29) % 30)}%`,
          '--speed': `${0.5 + (i % 5) * 0.13}s`,
        }}>
          <i style={{ background: COLORS[i % COLORS.length] }} />
        </span>
      ))}
    </div>
  );
}

function Winner({ draw, spinning }) {
  const chars = spinning || !draw ? ['?', '?', '?'] : String(draw.winningNumber).split('');
  return (
    <div className="winner" style={{ '--count': chars.length }} role="img"
      aria-label={spinning ? 'Drawing' : draw ? `Winning number ${draw.winningNumber}` : 'No winner yet'}>
      {chars.map((c, i) => (
        <span key={`${draw?.id}-${spinning}-${i}`} style={{ '--i': i }}><b>{c}</b></span>
      ))}
    </div>
  );
}

function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {Array.from({ length: 70 }, (_, i) => (
        <i key={i} style={{
          left: `${(i * 37) % 100}%`,
          background: COLORS[i % COLORS.length],
          animationDelay: `${(i % 14) * 0.06}s`,
          '--drift': `${((i * 53) % 160) - 80}px`,
        }} />
      ))}
    </div>
  );
}

function CopyButton({ text }) {
  const [label, setLabel] = useState('Copy reference');
  const copy = () => navigator.clipboard.writeText(text)
    .then(() => setLabel('Copied'), () => setLabel('Copy failed'));
  return <button type="button" onClick={copy}>{label}</button>;
}

export default function App() {
  const [min, setMin] = useState('1');
  const [max, setMax] = useState('1000');
  const [latest, setLatest] = useState(null);
  const [stats, setStats] = useState(null);
  const [history, setHistory] = useState({ data: [], total: 0, pages: 1 });
  const [page, setPage] = useState(1);
  const [day, setDay] = useState('');
  const [busy, setBusy] = useState(false);
  const [popup, setPopup] = useState(null);
  const [status, setStatus] = useState({ type: '', text: 'Ready to draw' });
  const [selected, setSelected] = useState(null);
  const [theme, setTheme] = useState(() => load('theme', 'light'));
  const [sound, setSound] = useState(() => load('sound', 'off') === 'on');
  const pending = useRef(null); // kept after a failure so a retry cannot draw twice
  const stage = useRef(null);
  const dialog = useRef(null);
  const seen = useRef(null); // newest draw already announced

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    save('theme', theme);
  }, [theme]);
  useEffect(() => save('sound', sound ? 'on' : 'off'), [sound]);
  useEffect(() => { if (selected) dialog.current.showModal(); }, [selected]);
  useEffect(() => {
    if (!busy || !sound) return;
    const timer = setInterval(() => beep(520), 130);
    return () => clearInterval(timer);
  }, [busy, sound]);

  const refresh = useCallback(async () => {
    const query = new URLSearchParams({ page, limit: 8 });
    if (day) {
      query.set('from', dayStart(day));
      query.set('to', dayStart(day, 1));
    }
    const [l, s, h] = await Promise.all([
      api('/draws/latest'), api('/statistics'), api(`/draws?${query}`),
    ]);
    seen.current ??= l.data?.id ?? 0;
    setLatest(l.data);
    setStats(s.data);
    setHistory(h);
  }, [page, day]);

  useEffect(() => {
    refresh().catch((e) => setStatus({ type: 'error', text: e.message }));
  }, [refresh]);

  // Every open page checks for new draws, so all viewers see the announcement
  useEffect(() => {
    if (busy) return;
    const timer = setInterval(() => {
      if (!document.hidden) refresh().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [busy, refresh]);

  useEffect(() => {
    if (busy || !latest || seen.current === null || latest.id <= seen.current) return;
    seen.current = latest.id;
    setPopup(latest);
    if (sound) [523, 659, 784, 1047].forEach((f, i) => beep(f, i * 0.12, 0.3));
  }, [latest, busy, sound]);

  const lo = Number(min);
  const hi = Number(max);
  const invalid =
    min.trim() === '' || max.trim() === '' || !Number.isInteger(lo) || !Number.isInteger(hi)
      ? 'Enter a whole number in both fields'
      : lo > hi ? 'Minimum cannot be greater than maximum' : '';

  async function draw(event) {
    event.preventDefault();
    if (busy || invalid) return;
    setBusy(true);
    setPopup(null);
    setStatus({ type: '', text: 'Mixing the balls...' });
    if (sound) beep(520); // unlocks audio while handling the click
    if (pending.current?.minNumber !== lo || pending.current?.maxNumber !== hi)
      pending.current = { minNumber: lo, maxNumber: hi, requestId: crypto.randomUUID() };
    try {
      const [result] = await Promise.all([
        api('/draw', pending.current),
        new Promise((done) => setTimeout(done, DRUM_TIME)),
      ]);
      pending.current = null;
      setLatest(result.data);
      setStatus({ type: 'success', text: 'Winner saved' });
      setPage(1);
      setDay('');
      await refresh().catch(() =>
        setStatus({ type: 'error', text: 'The winner is saved, but history could not reload' }));
    } catch (e) {
      if (e.status === 400 || e.status === 409) pending.current = null;
      setStatus({ type: 'error', text: e.message });
    } finally {
      setBusy(false);
    }
  }

  const bigScreen = () =>
    document.fullscreenElement ? document.exitFullscreen() : stage.current.requestFullscreen();

  return (
    <main>
      <header>
        <h1>Lucky Draw</h1>
        <nav>
          <button type="button" aria-pressed={sound} onClick={() => setSound(!sound)}>
            Sound {sound ? 'on' : 'off'}
          </button>
          <button type="button" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>
            {theme === 'light' ? 'Dark mode' : 'Light mode'}
          </button>
          <button type="button" onClick={bigScreen}>Big screen</button>
        </nav>
      </header>

      <div className="stage" ref={stage}>
        <Announcement draw={latest} busy={busy} popup={popup} onClose={() => setPopup(null)}>
          <Confetti key={popup?.id} />
        </Announcement>
        <section className="machine">
          <Drum spinning={busy} />
          <Winner draw={latest} spinning={busy} />
          <p className="caption">
            {busy ? 'Drawing the winner' : latest
              ? `Latest winner, drawn ${when(latest.createdAt)} from ${latest.minNumber} to ${latest.maxNumber}`
              : 'No winner yet'}
          </p>
        </section>

        <form className="card controls" onSubmit={draw} noValidate>
          <h2>Set your range</h2>
          <div className="presets">
            {PRESETS.map(([a, b]) => (
              <button type="button" key={b} disabled={busy} aria-pressed={lo === a && hi === b}
                onClick={() => { setMin(String(a)); setMax(String(b)); }}>
                {a} to {num(b)}
              </button>
            ))}
          </div>
          <div className="fields">
            <label>Minimum
              <input type="number" value={min} disabled={busy} onChange={(e) => setMin(e.target.value)} />
            </label>
            <label>Maximum
              <input type="number" value={max} disabled={busy} onChange={(e) => setMax(e.target.value)} />
            </label>
          </div>
          <p className="odds">
            {invalid || <><strong>1 in {num(hi - lo + 1)}</strong> chance for every number</>}
          </p>
          <button className="draw" disabled={busy || !!invalid}>
            {busy ? 'Drawing...' : 'Draw winner'}
          </button>
          <p className={`status ${status.type}`} role="status">{status.text}</p>
        </form>
      </div>

      <dl className="stats">
        {[
          ['Total draws', stats?.totalDraws],
          ['Unique winners', stats?.uniqueWinners],
          ['Most frequent winner', stats?.mostFrequent?.number,
            stats?.mostFrequent && `${stats.mostFrequent.times}x`],
          ['Current range', invalid ? undefined : `${lo} to ${hi}`],
        ].map(([title, value, note]) => (
          <div className="card" key={title}>
            <dt>{title}</dt>
            <dd>{value ?? '-'} {note && <small>{note}</small>}</dd>
          </div>
        ))}
      </dl>

      <section className="card history">
        <div className="history-head">
          <h2>Draw history</h2>
          <label>Date
            <input type="date" value={day} onChange={(e) => { setDay(e.target.value); setPage(1); }} />
          </label>
        </div>
        <ul>
          {history.data.map((d, i) => (
            <li key={d.id}>
              <button type="button" onClick={() => setSelected(d)}>
                <span className="ball" style={{ '--color': COLORS[i % COLORS.length] }}>
                  {d.winningNumber}
                </span>
                <span><strong>Draw #{d.id}</strong><small>{when(d.createdAt)}</small></span>
                <span className="range">{d.minNumber} to {d.maxNumber}</span>
              </button>
            </li>
          ))}
        </ul>
        {!history.data.length && (
          <p className="empty">
            {day ? 'No draws on this date.' : 'No draws yet. Set a range and draw a winner.'}
          </p>
        )}
        <div className="pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
          <span>Page {page} of {history.pages}</span>
          <button type="button" disabled={page >= history.pages} onClick={() => setPage(page + 1)}>Older</button>
        </div>
      </section>

      <dialog ref={dialog} onClose={() => setSelected(null)}>
        {selected && (
          <>
            <h2>Draw #{selected.id}</h2>
            <p className="big">{selected.winningNumber}</p>
            <p>From {selected.minNumber} to {selected.maxNumber}<br />{when(selected.createdAt)}</p>
            <p className="reference">{selected.drawReference}</p>
            <div className="actions">
              <CopyButton text={selected.drawReference} />
              <button type="button" onClick={() => dialog.current.close()}>Close</button>
            </div>
          </>
        )}
      </dialog>
    </main>
  );
}
