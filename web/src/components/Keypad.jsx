import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { haptic, isKeyboardOpen, onKeyboard } from '../lib/telegram.js';
import { Icon } from './Icon.jsx';
import { decimalSep, currencySymbol, symbolFirst, fractionDigits } from '../lib/format.js';
import { Spring } from '../lib/spring.js';

// ---- amount string helpers ("1250,5" style, sep-agnostic internally uses ".") ----

export function pressKey(amt, key) {
  if (key === 'back') return amt.slice(0, -1);
  if (key === 'clear') return '';
  if (key === '.') {
    if (amt.includes('.')) return amt;
    return (amt || '0') + '.';
  }
  const [int, frac] = amt.split('.');
  if (frac !== undefined) {
    if (frac.length >= 2) return amt;
    return amt + key;
  }
  if (key === '00' || key === '000') {
    if (!int || int === '0') return amt;
    return int.length + key.length > 12 ? amt : amt + key;
  }
  if (int === '0') return key;
  if ((int || '').length >= 11) return amt;
  return amt + key;
}

export const amountToMinor = (amt) => Math.round(parseFloat(amt || '0') * 100) || 0;

export function minorToAmount(minor) {
  if (!minor) return '';
  const s = (minor / 100).toFixed(2);
  return s.endsWith('.00') ? s.slice(0, -3) : s.replace(/0$/, '');
}

/**
 * Big amount readout. New digits "materialize" in; a shake (spring with an
 * initial velocity kick) tells the user something's missing.
 */
export function AmountDisplay({ amt, kind, shakeKey, placeholderHint, cur, children }) {
  const box = useRef(null);
  const shake = useRef(null);

  useLayoutEffect(() => {
    shake.current = new Spring(0, (x) => {
      if (box.current) box.current.style.transform = x ? `translateX(${x}px)` : '';
    }, { restDelta: 0.2 });
    return () => shake.current.stop();
  }, []);

  useEffect(() => {
    if (shakeKey) {
      shake.current.set(0);
      shake.current.to(0, { damping: 0.18, response: 0.22, velocity: 900 });
    }
  }, [shakeKey]);

  const sym = currencySymbol(cur);
  const [int = '', frac] = amt.split('.');
  const grouped = (int || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  const chars = grouped.split('');
  const empty = !amt;
  const len = grouped.length + (frac !== undefined ? frac.length + 1 : 0);
  const size = len > 11 ? 30 : len > 9 ? 36 : len > 7 ? 42 : 50;
  const symFirst = symbolFirst(cur);

  return (
    <div class={`amount-display ${empty ? 'empty' : ''} ${kind}`} style={{ '--size': `${size}px` }}>
      <div class="amount-line" ref={box}>
        {kind === 'income' && !empty && <span class="amount-sign">+</span>}
        {symFirst && <span class="amount-sym">{sym}</span>}
        <span class="amount-digits rounded num">
          {chars.map((c, i) => (
            <span key={`${i}-${chars.length}`} class={`digit ${i === chars.length - 1 && !empty ? 'digit-in' : ''}`}>
              {c}
            </span>
          ))}
          {frac !== undefined && (
            <>
              <span class="digit digit-in">{decimalSep()}</span>
              {frac.split('').map((c, i) => (
                <span key={`f${i}`} class="digit digit-in">
                  {c}
                </span>
              ))}
            </>
          )}
        </span>
        {!symFirst && <span class="amount-sym">{sym}</span>}
      </div>
      {placeholderHint && <div class="amount-hint">{placeholderHint}</div>}
      {children}
    </div>
  );
}

const TEXT_FIELD = 'textarea, input:not([type]), input[type=text], input[type=search]';
const isTextField = (el) => !!el?.matches?.(TEXT_FIELD);

/**
 * Calculator-style keypad. Feedback on pointer-down, haptic on the same frame.
 * Long-press backspace clears. Steps aside while a text field next to it is
 * focused: the system keyboard takes its place, and it returns on blur / Done.
 * The swap happens on the frame the screen actually resizes, so the sheet moves
 * once instead of dropping when the keypad goes and rising when the keyboard comes.
 */
export function Keypad({ onKey, onSubmit, submitLabel, submitDisabled, submitColor, cur }) {
  const whole = fractionDigits(cur) === 0;
  const hold = useRef(0);
  const pad = useRef(null);
  const [typing, setTyping] = useState(false);
  const [keyboard, setKeyboard] = useState(isKeyboardOpen);
  const [late, setLate] = useState(false);

  useEffect(() => onKeyboard(setKeyboard), []);

  // No system keyboard after a moment (hardware keyboard, desktop): just collapse.
  useEffect(() => {
    if (!typing || keyboard) return setLate(false);
    const t = setTimeout(() => setLate(true), 450);
    return () => clearTimeout(t);
  }, [typing, keyboard]);

  useEffect(() => {
    const host = pad.current.parentElement;
    const focusIn = (e) => setTyping(isTextField(e.target));
    const focusOut = (e) => setTyping(isTextField(e.relatedTarget));
    host.addEventListener('focusin', focusIn);
    host.addEventListener('focusout', focusOut);
    return () => {
      host.removeEventListener('focusin', focusIn);
      host.removeEventListener('focusout', focusOut);
    };
  }, []);
  const press = (k) => (e) => {
    e.preventDefault();
    haptic.tap();
    onKey(k);
    if (k === 'back') {
      clearTimeout(hold.current);
      hold.current = setTimeout(() => {
        haptic.medium();
        onKey('clear');
      }, 550);
    }
  };
  const release = () => clearTimeout(hold.current);

  const Key = ({ k, children, cls }) => (
    <button
      class={`key ${cls || ''}`}
      onPointerDown={press(k)}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
      data-no-pan
    >
      {children}
    </button>
  );

  return (
    <div class={`keypad ${keyboard || (typing && late) ? 'off' : typing ? 'hold' : ''}`} ref={pad} data-no-pan>
      <Key k="1">1</Key>
      <Key k="2">2</Key>
      <Key k="3">3</Key>
      <Key k="back" cls="key-fn">
        <Icon name="backspace" size={26} stroke={1.8} />
      </Key>
      <Key k="4">4</Key>
      <Key k="5">5</Key>
      <Key k="6">6</Key>
      <button
        class={`key key-submit ${submitDisabled ? 'disabled' : ''}`}
        style={submitColor ? { '--submit': submitColor } : undefined}
        onClick={() => {
          onSubmit();
        }}
        data-no-pan
      >
        <span class="key-submit-inner">
          <Icon name="check" size={30} stroke={2.6} />
          {submitLabel && <span class="key-submit-label">{submitLabel}</span>}
        </span>
      </button>
      <Key k="7">7</Key>
      <Key k="8">8</Key>
      <Key k="9">9</Key>
      {whole ? <Key k="000" cls="key-fn key-small">000</Key> : <Key k="." cls="key-fn">{decimalSep()}</Key>}
      <Key k="0">0</Key>
      <Key k="00" cls="key-small">00</Key>
    </div>
  );
}
