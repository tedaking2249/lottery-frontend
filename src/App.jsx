import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const when = (iso) => new Date(iso).toLocaleString();
const dayStart = (day, add = 0) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + add);
  return d.toISOString();
};

// One ball per digit. Spinning digits are decoration only: the winner comes from the server.
function Balls({ value, spinning }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!spinning) return;
    const timer = setInterval(() => setTick((t) => t + 1), 70);
    return () => clearInterval(timer);
  }, [spinning]);

  const chars = value === null ? ['?', '?', '?'] : String(value).split('');
  return (
    <div className="balls" style={{ '--count': chars.length }} role="img"
      aria-label={spinning ? 'Drawing' : value === null ? 'No winner yet' : `Winning number ${value}`}>
      {chars.map((c, i) => (
        <span key={`${i}-${spinning}-${value}`} className={spinning ? 'ball spin' : 'ball'}
          style={{ '--i': i }}>
          <b>{spinning ? (tick + i * 3) % 10 : c}</b>
        </span>
      ))}
    </div>
  );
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
  const [status, setStatus] = useState({ type: '', text: 'Ready to draw.' });
  const pending = useRef(null); // kept after a failure so a retry cannot draw twice
  const stage = useRef(null);

  const refresh = useCallback(async () => {
    const query = new URLSearchParams({ page, limit: 8 });
    if (day) {
      query.set('from', dayStart(day));
      query.set('to', dayStart(day, 1));
    }
    const [l, s, h] = await Promise.all([
      api('/draws/latest'), api('/statistics'), api(`/draws?${query}`),
    ]);
    setLatest(l.data);
    setStats(s.data);
    setHistory(h);
  }, [page, day]);

  useEffect(() => {
    refresh().catch((e) => setStatus({ type: 'error', text: e.message }));
  }, [refresh]);

  const lo = Number(min);
  const hi = Number(max);
  const invalid =
    min.trim() === '' || max.trim() === '' || !Number.isInteger(lo) || !Number.isInteger(hi)
      ? 'Enter a whole number in both fields.'
      : lo > hi ? 'Minimum cannot be greater than maximum.' : '';

  async function draw(event) {
    event.preventDefault();
    if (busy || invalid) return;
    setBusy(true);
    setStatus({ type: '', text: 'Drawing...' });
    if (pending.current?.minNumber !== lo || pending.current?.maxNumber !== hi)
      pending.current = { minNumber: lo, maxNumber: hi, requestId: crypto.randomUUID() };
    try {
      const [result] = await Promise.all([
        api('/draw', pending.current),
        new Promise((done) => setTimeout(done, 1600)),
      ]);
      pending.current = null;
      setLatest(result.data);
      setStatus({ type: 'success', text: `Saved. ${result.data.winningNumber} wins.` });
      setPage(1);
      setDay('');
      await refresh().catch(() =>
        setStatus({ type: 'error', text: 'The winner is saved, but history could not reload.' }));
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
          <a href="#history">History</a>
          <button type="button" className="quiet" onClick={bigScreen}>Big screen</button>
        </nav>
      </header>

      <section className="stage" ref={stage}>
        <h2>{busy ? 'Drawing the winner' : latest ? 'Latest winner' : 'No winner yet'}</h2>
        <Balls value={latest ? latest.winningNumber : null} spinning={busy} />
        <p className="meta">
          {!busy && latest
            ? <>Drawn {when(latest.createdAt)} from {latest.minNumber} to {latest.maxNumber}
                <br />Reference {latest.drawReference}</>
            : <>Every number in the range has the same chance.<br />&nbsp;</>}
        </p>

        <form onSubmit={draw} noValidate>
          <label>Minimum
            <input type="number" value={min} disabled={busy} onChange={(e) => setMin(e.target.value)} />
          </label>
          <label>Maximum
            <input type="number" value={max} disabled={busy} onChange={(e) => setMax(e.target.value)} />
          </label>
          <button className="draw" disabled={busy || !!invalid}>
            {busy ? 'Drawing...' : 'Draw winner'}
          </button>
        </form>
        <p className="odds">
          {invalid || `${(hi - lo + 1).toLocaleString()} numbers, each with a 1 in ${(hi - lo + 1).toLocaleString()} chance`}
        </p>
        <p className={`status ${status.type}`} role="status">{status.text}</p>
      </section>

      <dl className="stats">
        <div><dt>Total draws</dt><dd>{stats?.totalDraws ?? '-'}</dd></div>
        <div><dt>Unique winners</dt><dd>{stats?.uniqueWinners ?? '-'}</dd></div>
        <div><dt>Most frequent winner</dt>
          <dd>{stats?.mostFrequent?.number ?? '-'}
            {stats?.mostFrequent && <small> {stats.mostFrequent.times}x</small>}</dd></div>
        <div><dt>Current range</dt><dd className="range">{invalid ? '-' : `${lo} to ${hi}`}</dd></div>
      </dl>

      <section id="history">
        <div className="history-head">
          <h2>Draw history</h2>
          <label>Date
            <input type="date" value={day} onChange={(e) => { setDay(e.target.value); setPage(1); }} />
          </label>
        </div>
        <div className="scroll">
          <table>
            <thead>
              <tr><th>Draw</th><th>Winner</th><th>Range</th><th>Date and time</th><th>Reference</th></tr>
            </thead>
            <tbody>
              {history.data.map((d) => (
                <tr key={d.id}>
                  <td>#{d.id}</td>
                  <td><span className="chip">{d.winningNumber}</span></td>
                  <td>{d.minNumber} to {d.maxNumber}</td>
                  <td>{when(d.createdAt)}</td>
                  <td title={d.drawReference}>{d.drawReference.slice(0, 8)}</td>
                </tr>
              ))}
              {!history.data.length && (
                <tr><td colSpan="5" className="empty">
                  {day ? 'No draws on this date.' : 'No draws yet. Set a range and draw a winner.'}
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="pager">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
          <span>Page {page} of {history.pages}</span>
          <button type="button" disabled={page >= history.pages} onClick={() => setPage(page + 1)}>Older</button>
        </div>
      </section>
    </main>
  );
}