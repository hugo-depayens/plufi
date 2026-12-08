import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { toasts, dismissToast } from '../lib/store.js';
import { Icon } from './Icon.jsx';
import { haptic } from '../lib/telegram.js';
import { Spring } from '../lib/spring.js';

/** Inset grouped list section. */
export function Group({ title, footer, children, class: cls }) {
  return (
    <div class={`group ${cls || ''}`}>
      {title && <div class="group-title">{title}</div>}
      <div class="group-body">{children}</div>
      {footer && <div class="group-footer">{footer}</div>}
    </div>
  );
}

export function Cell({ icon, iconBg, title, subtitle, value, chevron, onClick, children, danger, class: cls }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag class={`cell ${onClick ? 'cell-tappable' : ''} ${danger ? 'cell-danger' : ''} ${cls || ''}`} onClick={onClick}>
      {icon && (
        <span class="cell-icon" style={iconBg ? { background: iconBg } : undefined}>
          {typeof icon === 'string' ? <Icon name={icon} size={18} stroke={2.2} /> : icon}
        </span>
      )}
      <span class="cell-main">
        <span class="cell-title">{title}</span>
        {subtitle && <span class="cell-subtitle">{subtitle}</span>}
      </span>
      {value !== undefined && <span class="cell-value">{value}</span>}
      {children}
      {chevron && <Icon name="chevronRight" size={16} stroke={2.4} class="cell-chevron" />}
    </Tag>
  );
}

/** iOS switch: the knob stretches on press and springs across. */
export function Switch({ checked, onChange }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      class={`switch ${checked ? 'on' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        haptic.tap();
        onChange(!checked);
      }}
    >
      <span class="switch-knob" />
    </button>
  );
}

/** Category badge: emoji on a tinted circle, or the first letter. */
export function CatIcon({ emoji, color, name, size = 40, debt }) {
  const c = color || '#8E8E93';
  return (
    <span
      class="cat-icon"
      style={{ '--c': c, width: `${size}px`, height: `${size}px`, fontSize: `${Math.round(size * 0.5)}px` }}
    >
      {debt ? <Icon name="debts" size={Math.round(size * 0.5)} stroke={2.2} /> : emoji || (name || '?').trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function Toasts() {
  const list = toasts.value;
  return (
    <div class="toasts">
      {list.map((x) => (
        <ToastItem key={x.id} item={x} />
      ))}
    </div>
  );
}

function ToastItem({ item }) {
  const el = useRef(null);
  useLayoutEffect(() => {
    const s = new Spring(1, (p) => {
      if (el.current) {
        el.current.style.transform = `translateY(${p * 120}%) scale(${1 - p * 0.15})`;
        el.current.style.opacity = String(1 - p);
      }
    }, { restDelta: 0.002 });
    s.to(0, { damping: 0.78, response: 0.4 });
    return () => s.stop();
  }, []);
  return (
    <div class="toast glass" ref={el}>
      {item.icon && <Icon name={item.icon} size={20} stroke={2.4} class="toast-icon" />}
      <span class="toast-text">{item.text}</span>
      {item.action && (
        <button
          class="toast-action"
          onClick={() => {
            haptic.tap();
            dismissToast(item.id);
            item.onAction?.();
          }}
        >
          {item.action}
        </button>
      )}
    </div>
  );
}

/** Skeleton shimmer block. */
export function Skeleton({ h = 16, w = '100%', r = 8, style }) {
  return <span class="skeleton" style={{ height: `${h}px`, width: typeof w === 'number' ? `${w}px` : w, borderRadius: `${r}px`, ...style }} />;
}

/** Runs `fn` once per mount after layout; handy for entrance animations. */
export function useMountAnimation(ref, cls = 'enter') {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.add(cls);
    const id = setTimeout(() => el.classList.remove(cls), 700);
    return () => clearTimeout(id);
  }, []);
}
