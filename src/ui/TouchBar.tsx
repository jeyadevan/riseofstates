/**
 * Buttons for fingers: what only the keyboard does on a desktop (Esc, H and
 * "."), and the Library and the menu, which the top bar can push off a
 * narrow screen. Shown once a touch has been seen, or from the start on a
 * device whose main pointer is coarse.
 */
export function TouchBar({
  busy,
  shown = false,
  aside = false,
  onClear,
  onHome,
  onIdle,
  onLibrary,
  onMenu,
  researchReady = false,
}: {
  /** Placing a building, or an attack-move or spy errand armed: the first button cancels it. */
  busy: boolean;
  /** A touch has been seen (the bar also shows on coarse-pointer devices without it). */
  shown?: boolean;
  /** The Library is open on the right: the buttons move to its left. */
  aside?: boolean;
  onClear: () => void;
  onHome: () => void;
  onIdle: () => void;
  onLibrary?: () => void;
  onMenu?: () => void;
  /** Research or the next age can be bought: the Library button lights up. */
  researchReady?: boolean;
}) {
  return (
    <nav className={`touch-bar${shown ? ' on' : ''}${aside ? ' aside' : ''}`} aria-label="Touch controls">
      {onLibrary && (
        <button className={`touch-btn${researchReady ? ' ready' : ''}`} onClick={onLibrary} aria-label="Open the Library: research and the next age">
          Library
        </button>
      )}
      <button className="touch-btn" onClick={onClear} aria-label={busy ? 'Cancel placing or the armed order' : 'Clear the selection'}>
        {busy ? 'Cancel' : 'Clear'}
      </button>
      <button className="touch-btn" onClick={onHome} aria-label="Look at your city">
        Home
      </button>
      <button className="touch-btn" onClick={onIdle} aria-label="Select the next idle citizen">
        Idle citizen
      </button>
      {onMenu && (
        <button className="touch-btn" onClick={onMenu} aria-label="Pause, save or load">
          Menu
        </button>
      )}
    </nav>
  );
}
