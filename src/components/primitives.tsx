import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
  type RefObject,
} from 'react';
import { Check, ChevronDown, CircleDashed } from 'lucide-react';
import type { Verdict } from '../data/types';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
};

export function Button({ variant = 'secondary', size = 'md', icon, className = '', children, ...props }: ButtonProps) {
  const sizes = {
    sm: 'h-8 px-2.5 text-xs',
    md: 'h-9 px-3.5 text-[13px]',
    lg: 'h-10 px-4 text-sm',
  };
  const variants = {
    primary: 'primary rounded-md font-medium',
    secondary: 'control rounded-md font-medium',
    ghost: 'rounded-md text-[var(--text-secondary)] hover:bg-[var(--surface-2)] hover:text-[var(--text)]',
    danger: 'rounded-md border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/15',
  };

  return (
    <button
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45 ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
    >
      {icon}
      {children}
    </button>
  );
}

export function useDismissiblePopover({
  open,
  onOpenChange,
  rootRef,
  triggerRef,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  rootRef: RefObject<HTMLElement | null>;
  triggerRef?: RefObject<HTMLElement | null>;
}) {
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        onOpenChange(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onOpenChange(false);
        triggerRef?.current?.focus();
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onOpenChange, rootRef, triggerRef]);
}

export function Popover({
  open: controlledOpen,
  onOpenChange,
  trigger,
  triggerClassName = '',
  triggerAriaLabel,
  triggerDisabled = false,
  ariaHasPopup = 'menu',
  contentRole = 'menu',
  align = 'right',
  className = '',
  contentClassName = '',
  children,
}: {
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  trigger: ReactNode;
  triggerClassName?: string;
  triggerAriaLabel?: string;
  triggerDisabled?: boolean;
  ariaHasPopup?: 'menu' | 'listbox' | 'dialog' | 'true';
  contentRole?: 'menu' | 'listbox' | 'dialog';
  align?: 'left' | 'right';
  className?: string;
  contentClassName?: string;
  children: ReactNode;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const setOpen = (next: boolean) => {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const contentId = useId();

  useDismissiblePopover({
    open,
    onOpenChange: setOpen,
    rootRef,
    triggerRef,
  });

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={triggerDisabled}
        aria-label={triggerAriaLabel}
        aria-haspopup={ariaHasPopup}
        aria-expanded={open}
        aria-controls={open ? contentId : undefined}
        onClick={() => {
          if (triggerDisabled) return;
          setOpen(!open);
        }}
        className={triggerClassName}
      >
        {trigger}
      </button>
      {open && (
        <div
          id={contentId}
          role={contentRole}
          className={`popover-elevation fade-in absolute top-[calc(100%+6px)] z-50 rounded-lg border border-[#323642] bg-[#191b22] p-1 opacity-100 ${
            align === 'right' ? 'right-0' : 'left-0'
          } ${contentClassName}`}
          style={{ backgroundColor: '#191b22' }}
        >
          {children}
        </div>
      )}
    </div>
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  value,
  onChange,
  options,
  prefix,
  ariaLabel,
  className = '',
  menuAlign = 'left',
  minWidthClass = 'min-w-[120px]',
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<string | SelectOption>;
  prefix?: string;
  ariaLabel?: string;
  className?: string;
  menuAlign?: 'left' | 'right';
  minWidthClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const normalized: SelectOption[] = options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: opt } : opt,
  );
  const current = normalized.find((o) => o.value === value) ?? normalized[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`control inline-flex h-8 w-full items-center justify-between gap-2 rounded-md px-2.5 text-xs ${minWidthClass} ${
          open ? 'border-[var(--border-strong)] bg-[var(--surface-3)] text-[var(--text)]' : ''
        }`}
      >
        <span className="flex min-w-0 items-center gap-1 truncate">
          {prefix && <span className="text-[var(--text-muted)]">{prefix}</span>}
          <span className="truncate font-medium text-[var(--text-prose)]">{current?.label ?? value}</span>
        </span>
        <ChevronDown
          size={13}
          className={`shrink-0 text-[var(--text-muted)] transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          className={`popover-elevation fade-in absolute top-[calc(100%+6px)] z-50 max-h-[260px] min-w-full overflow-y-auto rounded-lg border border-[#323642] bg-[#191b22] p-1 opacity-100 ${
            menuAlign === 'right' ? 'right-0' : 'left-0'
          }`}
          style={{ backgroundColor: '#191b22' }}
        >
          {normalized.map((opt) => {
            const selected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-[5px] px-2.5 py-1.5 text-left text-xs transition-colors ${
                  selected
                    ? 'bg-[#1f2f4d] font-medium text-[#9ec2ff]'
                    : 'text-[var(--text-prose)] hover:bg-[#252833] hover:text-[var(--text)]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {selected && <Check size={12} className="shrink-0 text-[var(--accent)]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  className = '',
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`inline-flex h-8 items-center gap-2 rounded-md px-1 text-xs text-[var(--text-secondary)] transition hover:text-[var(--text)] ${className}`}
    >
      <span
        className={`relative h-[16px] w-[28px] rounded-full border transition-colors ${
          checked
            ? 'border-[var(--accent)] bg-[var(--accent)]'
            : 'border-[var(--border-strong)] bg-[var(--surface-2)]'
        }`}
      >
        <span
          className={`absolute left-[2px] top-[2px] h-[10px] w-[10px] rounded-full bg-white shadow-sm transition-transform duration-150 ${
            checked ? 'translate-x-[12px]' : 'translate-x-0'
          }`}
        />
      </span>
      {label && <span>{label}</span>}
    </button>
  );
}

export function CheckerBadge({ type }: { type: string }) {
  const normalized = (type || 'exact').toLowerCase();
  const cls =
    normalized === 'multi' || normalized === 'multi_valid'
      ? 'checker-multi'
      : normalized === 'yes_no' || normalized === 'yes/no'
        ? 'checker-yesno'
        : normalized === 'float' || normalized === 'float_tol'
          ? 'checker-float'
          : 'checker-exact';
  const label =
    normalized === 'yes_no'
      ? 'yes/no'
      : normalized === 'float_tol'
        ? 'float'
        : normalized === 'multi_valid'
          ? 'multi'
          : normalized;
  return (
    <span className={`inline-flex items-center rounded-[5px] px-1.5 py-[2px] font-mono text-[10.5px] font-medium leading-4 ${cls}`}>
      {label}
    </span>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-[14px] font-semibold tracking-[0.06em] text-[var(--text)]">
      <span className="flex h-6 w-6 items-center justify-center rounded-[5px] border border-[var(--border-strong)] bg-[var(--surface-2)] font-mono text-[10px] font-medium text-[var(--text-prose)] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
        &lt;/&gt;
      </span>
      {!compact && <span>FIFO</span>}
    </span>
  );
}

export function Avatar({
  size = 'sm',
  src,
  name,
  className = '',
}: {
  size?: 'xs' | 'sm' | 'md' | 'lg';
  src?: string;
  name?: string;
  className?: string;
}) {
  const sizes = { xs: 'h-5 w-5 text-[9px]', sm: 'h-7 w-7 text-[11px]', md: 'h-9 w-9 text-xs', lg: 'h-14 w-14 text-lg' };
  if (src) {
    return (
      <img
        src={src}
        alt={name ?? 'User avatar'}
        referrerPolicy="no-referrer"
        className={`shrink-0 rounded-full border border-[var(--border-strong)] object-cover ${sizes[size]} ${className}`}
      />
    );
  }
  if (name) {
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--border-strong)] bg-[var(--surface-2)] font-semibold text-[var(--text)] ${sizes[size]} ${className}`}
        aria-label={`${name} avatar`}
      >
        {name[0]?.toUpperCase()}
      </span>
    );
  }
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border-strong)] bg-[var(--surface-2)] ${sizes[size]} ${className}`}
      aria-label="Account avatar"
    >
      <svg viewBox="0 0 40 40" className="h-full w-full" aria-hidden="true">
        <rect width="40" height="40" fill="#16181d" />
        <path d="M0 10h15v8H7v8H0M40 8H24v8h9v9h7M8 40V28l12-12 12 12v12M0 33l10-10M40 31 27 18" fill="none" stroke="#7d8494" strokeWidth="1.25" />
        <path d="M15 0v10M24 16v9h9" fill="none" stroke="#4c515e" strokeWidth="1" />
      </svg>
    </span>
  );
}

export function RatingText({ rating, className = '' }: { rating: number; className?: string }) {
  const color =
    rating < 1200
      ? 'text-[#9ca3af]'
      : rating < 1400
        ? 'text-[#4ade80]'
        : rating < 1600
          ? 'text-[#2dd4bf]'
          : rating < 1900
            ? 'text-[#60a5fa]'
            : rating < 2100
              ? 'text-[#c084fc]'
              : rating < 2400
                ? 'text-[#fb923c]'
                : 'text-[#f87171]';
  return <span className={`font-mono tabular-nums ${color} ${className}`}>{rating}</span>;
}

export function VerdictBadge({ verdict, compact = false }: { verdict: Verdict | 'Ran'; compact?: boolean }) {
  let color = 'verdict-neutral';
  let label: string = verdict;
  if (verdict === 'Accepted') color = 'verdict-accepted';
  if (verdict === 'Wrong Answer') {
    color = 'verdict-wrong';
    label = compact ? 'WA' : verdict;
  }
  if (verdict === 'Memory Limit Exceeded') {
    color = 'verdict-mle';
    label = compact ? 'MLE' : verdict;
  }
  if (verdict === 'Time Limit Exceeded') {
    color = 'verdict-tle';
    label = compact ? 'TLE' : verdict;
  }
  if (verdict === 'Runtime Error') {
    color = 'verdict-wrong';
    label = compact ? 'RE' : verdict;
  }
  if (verdict === 'Compilation Error') {
    color = 'verdict-neutral';
    label = compact ? 'CE' : verdict;
  }
  if (verdict === 'Ran') {
    color = 'checker-multi';
    label = 'Ran';
  }
  return (
    <span className={`inline-flex items-center gap-1 rounded-[5px] px-1.5 py-[2px] text-[10.5px] font-medium leading-4 ${color}`}>
      {verdict === 'Accepted' && <Check size={11} strokeWidth={2.6} />}
      {label}
    </span>
  );
}

export function StatusIcon({ status }: { status: 'solved' | 'attempted' | 'unseen' }) {
  if (status === 'solved') return <Check size={14} strokeWidth={2.5} className="text-[var(--positive)]" aria-label="Solved" />;
  if (status === 'attempted') return <CircleDashed size={14} strokeWidth={2} className="text-[var(--warning)]" aria-label="Attempted" />;
  return (
    <span className="inline-block h-[14px] w-[14px]" aria-label="Unseen">
      <span className="sr-only">Unseen</span>
    </span>
  );
}

const tokenPattern = /(\/\/.*|#include\s*<[^>]+>|#.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:int|long|auto|void|return|if|else|for|while|class|public|static|new|fn|let|mut|def|import|from|const|true|false|nullptr|using|namespace|cin|cout|std|String|Scanner|print|range)\b|\b\d+\b)/g;

function highlightedLine(line: string, lineIndex: number) {
  const pieces: { value: string; type: string }[] = [];
  let lastIndex = 0;
  for (const match of line.matchAll(tokenPattern)) {
    const value = match[0];
    const index = match.index ?? 0;
    if (index > lastIndex) pieces.push({ value: line.slice(lastIndex, index), type: '' });
    const type =
      value.startsWith('//') || (value.startsWith('#') && !value.startsWith('#include'))
        ? 'comment'
        : value.startsWith('#include')
          ? 'directive'
          : value.startsWith('"') || value.startsWith("'")
            ? 'string'
            : /^\d/.test(value)
              ? 'number'
              : 'keyword';
    pieces.push({ value, type });
    lastIndex = index + value.length;
  }
  if (lastIndex < line.length) pieces.push({ value: line.slice(lastIndex), type: '' });
  return (
    <span className="flex min-h-[21px]" key={lineIndex}>
      <span className="mr-5 inline-block w-7 shrink-0 select-none text-right text-[#4b515e]">{lineIndex + 1}</span>
      <span>
        {pieces.map((piece, index) => (
          <span className={`code-${piece.type}`} key={`${lineIndex}-${index}`}>
            {piece.value}
          </span>
        ))}
      </span>
    </span>
  );
}

export function CodeViewer({ code, className = '', languageLabel }: { code: string; className?: string; languageLabel?: string }) {
  return (
    <div className={`overflow-auto bg-[var(--canvas)] ${className}`}>
      {languageLabel && (
        <div className="border-b border-[var(--border)] px-3 py-2 text-[11px] text-[var(--text-muted)]">
          {languageLabel}
        </div>
      )}
      <pre className="min-w-max p-3 font-mono text-[12px] leading-[21px] text-[var(--text-prose)]">
        <code>{code.split('\n').map(highlightedLine)}</code>
      </pre>
    </div>
  );
}

export function SectionHeading({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 border-b border-[var(--border)] px-4">
      <div className="flex min-w-0 items-baseline gap-3">
        <h2 className="truncate text-sm font-semibold text-[var(--text)]">{title}</h2>
        {detail && <span className="truncate text-xs text-[var(--text-muted)]">{detail}</span>}
      </div>
      {action}
    </div>
  );
}

export function timeAgo(timestamp: number) {
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
