/**
 * The small tab on the edge of a HUD bar that tucks the bar away or brings it
 * back. Its chevron points the way the bar will go.
 */
export function HudTab({ edge, open, what, onToggle }: { edge: 'top' | 'bottom'; open: boolean; what: string; onToggle: () => void }) {
  const up = edge === 'top' ? open : !open;
  const label = `${open ? 'Hide' : 'Show'} ${what}`;
  return (
    <button type="button" className={`hud-tab hud-tab-${edge}`} aria-expanded={open} aria-label={label} title={`${label} (F9 for both bars)`} onClick={onToggle}>
      <svg width="12" height="7" viewBox="0 0 12 7" aria-hidden="true">
        <path d={up ? 'M1 6 6 1 11 6' : 'M1 1 6 6 11 1'} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );
}

/** Which HUD bars are out: the top bar in full (else a slim strip), the bottom console (else hidden). */
export interface HudLayout {
  top: boolean;
  bottom: boolean;
}

const KEY = 'ros.hudLayout';

export function loadHudLayout(): HudLayout {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<HudLayout> | null;
    return { top: v?.top !== false, bottom: v?.bottom !== false };
  } catch {
    return { top: true, bottom: true };
  }
}

export function saveHudLayout(l: HudLayout): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    // private browsing: the choice lasts this session only
  }
}
