import { useEffect, useState } from 'preact/hooks';
import { Icon } from './Icon.jsx';
import { haptic, isKeyboardOpen, onKeyboard, keepFocusedInView } from '../lib/telegram.js';
import { t } from '../lib/i18n.js';

const TEXT = 'textarea, input:not([type]), input[type=text], input[type=search]';
const touch = matchMedia('(pointer: coarse)');

/**
 * A "Done" bar that sits on top of the system keyboard, like iOS apps have.
 * Telegram's webview on iOS has none, and tapping outside a field does not close
 * the keyboard there. So the keyboard goes away by: the bar's button, the return
 * key of any single-line field, or a tap on an empty (non-interactive) spot.
 * While the bar shows, sheets get shorter by its height (:root.kb-bar), so it
 * never covers anything.
 */
export function KeyboardDone() {
  const [field, setField] = useState(null);
  const [keyboard, setKeyboard] = useState(isKeyboardOpen);
  const [late, setLate] = useState(false);

  useEffect(() => onKeyboard(setKeyboard), []);

  useEffect(() => {
    const focusIn = (e) => setField(e.target.matches?.(TEXT) ? e.target : null);
    const focusOut = () => requestAnimationFrame(() => {
      const a = document.activeElement;
      setField(a?.matches?.(TEXT) ? a : null);
    });
    const enter = (e) => {
      if (e.key === 'Enter' && e.target.matches?.('input') && e.target.matches(TEXT)) e.target.blur();
    };
    const tapAway = (e) => {
      const a = document.activeElement;
      if (!a?.matches?.(TEXT) || a.contains(e.target)) return;
      if (e.target.closest?.('button, a, input, textarea, select, label, [role=button], [data-keep-focus]')) return;
      a.blur();
    };
    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', focusOut);
    document.addEventListener('keydown', enter);
    document.addEventListener('pointerdown', tapAway);
    return () => {
      document.removeEventListener('focusin', focusIn);
      document.removeEventListener('focusout', focusOut);
      document.removeEventListener('keydown', enter);
      document.removeEventListener('pointerdown', tapAway);
    };
  }, []);

  // Show with the keyboard; if no keyboard resize ever comes (some webviews), show anyway.
  useEffect(() => {
    if (!field || keyboard) return setLate(false);
    const id = setTimeout(() => setLate(true), 450);
    return () => clearTimeout(id);
  }, [field, keyboard]);

  const shown = !!field && touch.matches && (keyboard || late);
  useEffect(() => {
    document.documentElement.classList.toggle('kb-bar', shown);
    if (shown) requestAnimationFrame(keepFocusedInView); // the bar took some height
  }, [shown]);
  useEffect(() => () => document.documentElement.classList.remove('kb-bar'), []);

  if (!shown) return null;
  return (
    <div class="kb-done-bar">
      <button
        class="kb-done pressable"
        onMouseDown={(e) => e.preventDefault() /* no focus jump before the blur */}
        onClick={() => {
          haptic.tap();
          field.blur();
        }}
      >
        <Icon name="check" size={17} stroke={3} />
        {t('done')}
      </button>
    </div>
  );
}
