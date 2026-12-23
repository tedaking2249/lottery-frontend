import { useEffect, useRef } from 'react';
import './announce.css';

const when = (iso) => new Date(iso).toLocaleString();

export default function Announcement({ draw, busy, popup, onClose, children }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (popup && !dialog.current.open) dialog.current.showModal();
  }, [popup]);

  const number = busy || !draw ? '???' : String(draw.winningNumber);

  return (
    <>
      <section className="official" aria-live="polite">
        <h2>{busy ? 'Drawing now...' : draw ? 'Official winning number' : 'No winner yet'}</h2>
        <p className="huge" style={{ '--len': Math.max(number.length, 3) }}>{number}</p>
        {!busy && draw && (
          <p>Draw #{draw.id}, {when(draw.createdAt)}<br />Reference {draw.drawReference}</p>
        )}
      </section>

      <dialog ref={dialog} className="announce" onClose={onClose}>
        {popup && (
          <>
            {children}
            <h2>We have a winner!</h2>
            <p className="huge" style={{ '--len': Math.max(String(popup.winningNumber).length, 3) }}>
              {popup.winningNumber}
            </p>
            <p>Draw #{popup.id}, numbers {popup.minNumber} to {popup.maxNumber}<br />
              Reference {popup.drawReference}</p>
            <button type="button" autoFocus onClick={() => dialog.current.close()}>Close</button>
          </>
        )}
      </dialog>
    </>
  );
}
