import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Check, CircleDashed } from 'lucide-react';
import type { Verdict } from '../data/types';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: ReactNode;
};

export function Button({ variant = 'secondary', size = 'md', icon, className = '', children, ...props }: ButtonProps) {
  const sizes = {
    sm: 'h-8 px-2.5 text-xs',
    md: 'h-9 px-3 text-[13px]',
    lg: 'h-10 px-4 text-sm',
  };
  const variants = {
    primary: 'primary rounded-md font-medium',
    secondary: 'control rounded-md font-medium',
    ghost: 'rounded-md text-zinc-400 hover:bg-zinc-800/70 hover:text-zinc-100',
    danger: 'rounded-md border border-red-500/25 bg-red-500/10 text-red-300 hover:bg-red-500/15',
  };

  return (
    <button className={`inline-flex shrink-0 items-center justify-center gap-2 transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {icon}
      {children}
    </button>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap text-[15px] font-bold tracking-[.04em] text-zinc-100">
      <span className="font-mono text-[17px] font-medium tracking-tight text-zinc-200">&lt;/&gt;</span>
      {!compact && <span>CODEBASE</span>}
    </span>
  );
}

export function Avatar({ size = 'sm', className = '' }: { size?: 'xs' | 'sm' | 'md' | 'lg'; className?: string }) {
  const sizes = { xs: 'h-6 w-6', sm: 'h-7 w-7', md: 'h-9 w-9', lg: 'h-14 w-14' };
  return (
    <span className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-zinc-700 bg-[#18181b] ${sizes[size]} ${className}`} aria-label="user_0x avatar">
      <svg viewBox="0 0 40 40" className="h-full w-full" aria-hidden="true">
        <rect width="40" height="40" fill="#17171a" />
        <path d="M0 10h15v8H7v8H0M40 8H24v8h9v9h7M8 40V28l12-12 12 12v12M0 33l10-10M40 31 27 18" fill="none" stroke="#8b8b95" strokeWidth="1.35" />
        <path d="M15 0v10M24 16v9h9" fill="none" stroke="#56565f" strokeWidth="1.1" />
      </svg>
    </span>
  );
}

export function RatingText({ rating, className = '' }: { rating: number; className?: string }) {
  const color = rating < 1200 ? 'text-[#9ca3af]' : rating < 1400 ? 'text-[#4ade80]' : rating < 1600 ? 'text-[#2dd4bf]' : rating < 1900 ? 'text-[#60a5fa]' : rating < 2100 ? 'text-[#c084fc]' : rating < 2400 ? 'text-[#fb923c]' : 'text-[#f87171]';
  return <span className={`tabular-nums ${color} ${className}`}>{rating}</span>;
}

export function VerdictBadge({ verdict, compact = false }: { verdict: Verdict; compact?: boolean }) {
  let color = 'verdict-neutral';
  let label: string = verdict;
  if (verdict === 'Accepted') color = 'verdict-accepted';
  if (verdict === 'Wrong Answer') { color = 'verdict-wrong'; label = compact ? 'WA' : verdict; }
  if (verdict === 'Memory Limit Exceeded') { color = 'verdict-mle'; label = compact ? 'MLE' : verdict; }
  if (verdict === 'Time Limit Exceeded') { color = 'verdict-tle'; label = compact ? 'TLE' : verdict; }
  if (verdict === 'Compilation Error') { color = 'verdict-neutral'; label = compact ? 'CE' : verdict; }
  return <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-[11px] font-medium ${color}`}>{verdict === 'Accepted' && <Check size={12} />}{label}</span>;
}

export function StatusIcon({ status }: { status: 'solved' | 'attempted' | 'unseen' }) {
  if (status === 'solved') return <Check size={15} strokeWidth={2.5} className="text-[#4ade80]" aria-label="Solved" />;
  if (status === 'attempted') return <CircleDashed size={15} strokeWidth={2} className="text-[#fbbf24]" aria-label="Attempted" />;
  return <span className="inline-block h-[15px] w-[15px]" aria-label="Unseen"><span className="sr-only">Unseen</span></span>;
}

const tokenPattern = /(\/\/.*|#include\s*<[^>]+>|#.*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:int|long|auto|void|return|if|else|for|while|class|public|static|new|fn|let|mut|def|import|from|const|true|false|nullptr|using|namespace|cin|cout|std|String|Scanner|print|range)\b|\b\d+\b)/g;

function highlightedLine(line: string, lineIndex: number) {
  const pieces: { value: string; type: string }[] = [];
  let lastIndex = 0;
  for (const match of line.matchAll(tokenPattern)) {
    const value = match[0];
    const index = match.index ?? 0;
    if (index > lastIndex) pieces.push({ value: line.slice(lastIndex, index), type: '' });
    const type = value.startsWith('//') || (value.startsWith('#') && !value.startsWith('#include')) ? 'comment'
      : value.startsWith('#include') ? 'directive'
        : value.startsWith('"') || value.startsWith("'") ? 'string'
          : /^\d/.test(value) ? 'number' : 'keyword';
    pieces.push({ value, type });
    lastIndex = index + value.length;
  }
  if (lastIndex < line.length) pieces.push({ value: line.slice(lastIndex), type: '' });
  return (
    <span className="flex min-h-[21px]" key={lineIndex}>
      <span className="mr-5 inline-block w-7 shrink-0 select-none text-right text-[#55555d]">{lineIndex + 1}</span>
      <span>{pieces.map((piece, index) => <span className={`code-${piece.type}`} key={`${lineIndex}-${index}`}>{piece.value}</span>)}</span>
    </span>
  );
}

export function CodeViewer({ code, className = '', languageLabel }: { code: string; className?: string; languageLabel?: string }) {
  return (
    <div className={`overflow-auto bg-[#101013] ${className}`}>
      {languageLabel && <div className="border-b border-[#242428] px-3 py-2 text-[11px] text-zinc-500">{languageLabel}</div>}
      <pre className="min-w-max p-3 font-mono text-[12px] leading-[21px] text-zinc-300"><code>{code.split('\n').map(highlightedLine)}</code></pre>
    </div>
  );
}

export function SectionHeading({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 border-b border-[#242428] px-4">
      <div className="flex min-w-0 items-baseline gap-3">
        <h2 className="truncate text-sm font-semibold text-zinc-100">{title}</h2>
        {detail && <span className="truncate text-xs text-zinc-500">{detail}</span>}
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
