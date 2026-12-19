/**
 * Buttons for what only the keyboard does on a desktop (Esc, H and "."),
 * for fingers. Shown once a touch has been seen, or from the start on a
 * device whose main pointer is coarse.
 */
export function TouchBar({
  busy,
  shown = false,
  onClear,
  onHome,
  onIdle,
}: {
  /** Placing a building, or an attack-move or spy errand armed: the first button cancels it. */
  busy: boolean;
  /** A touch has been seen (the bar also shows on coarse-pointer devices without it). */
  shown?: boolean;
  onClear: () => void;
  onHome: () => void;
  onIdle: () => void;
}) {
  return (
    <nav className={`touch-bar${shown ? ' on' : ''}`} aria-label="Touch controls">
      <button className="touch-btn" onClick={onClear} aria-label={busy ? 'Cancel placing or the armed order' : 'Clear the selection'}>
        {busy ? 'Cancel' : 'Clear'}
      </button>
      <button className="touch-btn" onClick={onHome} aria-label="Look at your city">
        Home
      </button>
      <button className="touch-btn" onClick={onIdle} aria-label="Select the next idle citizen">
        Idle citizen
      </button>
    </nav>
  );
}
