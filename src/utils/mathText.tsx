import type { ReactNode } from 'react';
import katex from 'katex';

function renderKatex(expr: string, displayMode = false): string {
  return katex.renderToString(expr, {
    displayMode,
    throwOnError: false,
    output: 'html',
    strict: false,
  });
}

function normalizeAsciiMath(raw: string): string {
  let s = raw.trim();
  // Convert parenthesized subscripts like i_(k-1) -> i_{k-1}
  s = s.replace(/([a-zA-Z])_\(([^)]+)\)/g, '$1_{$2}');
  // Convert power parentheses like 10^(9) -> 10^{9}
  s = s.replace(/\^\(([^)]+)\)/g, '^{$1}');
  // Convert multi-char subscript/exponent identifiers carefully (keep single letters intact)
  s = s.replace(/\s*<=\s*/g, ' \\le ');
  s = s.replace(/\s*>=\s*/g, ' \\ge ');
  s = s.replace(/\s*!=\s*/g, ' \\ne ');
  s = s.replace(/\s*\*\s*/g, ' \\cdot ');
  s = s.replace(/\.\.\./g, '\\dots');
  // Group large bare integer bounds visually (e.g. 200000 -> 200\,000) only for >= 5 digits
  s = s.replace(/\b(\d{1,3})(\d{3})(\d{3})\b/g, '$1\\,$2\\,$3');
  s = s.replace(/\b(\d{1,3})(\d{3})\b/g, (_, a: string, b: string) => (a.length + b.length >= 5 ? `${a}\\,${b}` : `${a}${b}`));
  return s;
}

// Match explicit code spans, explicit LaTeX, pseudo-code assignments like new_a[i_2] = old_a[i_1],
// braced pairs like {x_i, y_i}, chained inequalities, subscript/power vars, and comparisons.
const INLINE_TOKEN_RE =
  /(\$\$[\s\S]+?\$\$|\$[^$\n]+?\$|`[^`\n]+`|\b(?:[a-z]+_[a-z]+\[[^\]]+\](?:\s*=\s*[a-z]+_[a-z]+\[[^\]]+\])?)\b|\{[a-zA-Z0-9_(),\s]+\}|(?:\b\d+\s*(?:<=|>=|<|>|=|!=)\s*)?(?:[a-zA-Z](?:_\([^)]+\)|_[a-zA-Z0-9]+|\^\{[^}]+\}|\^\d+)?(?:\[[^\]]+\])?(?:\s*(?:<=|>=|!=|<|>|=|\+|-|\*)\s*(?:(?:\d+\s*\*\s*)?10\^\d+|[a-zA-Z0-9]+(?:_\([^)]+\)|_[a-zA-Z0-9]+)?|\.\.\.))+)|\b[a-zA-Z]_\([^)]+\)|\b[a-zA-Z]_[a-zA-Z0-9]+\b|\b\d+\^(?:\([^)]+\)|\{[^}]+\}|\d+)\b|\b\d+\s*\*\s*10\^\d+\b|(?<=\s|\(|,)\.{3}(?=\s|\)|,|$))/g;

function renderAsciiInline(segment: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;

  for (const match of segment.matchAll(INLINE_TOKEN_RE)) {
    const token = match[0];
    const start = match.index ?? 0;
    if (start > last) {
      out.push(<span key={`${keyPrefix}-t-${last}`}>{segment.slice(last, start)}</span>);
    }

    if (token.startsWith('$$') && token.endsWith('$$')) {
      const latex = token.slice(2, -2).trim();
      out.push(
        <span
          key={`${keyPrefix}-d-${start}`}
          dangerouslySetInnerHTML={{ __html: renderKatex(latex, true) }}
        />,
      );
    } else if (token.startsWith('$') && token.endsWith('$')) {
      const latex = token.slice(1, -1).trim();
      out.push(
        <span
          key={`${keyPrefix}-m-${start}`}
          dangerouslySetInnerHTML={{ __html: renderKatex(latex, false) }}
        />,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      out.push(<code key={`${keyPrefix}-c-${start}`}>{token.slice(1, -1)}</code>);
    } else if (/[a-z]+_[a-z]+\[/.test(token)) {
      // Preserve snake_case array assignments as clean inline code
      out.push(<code key={`${keyPrefix}-code-${start}`}>{token}</code>);
    } else if (token === '...') {
      out.push(
        <span key={`${keyPrefix}-ell-${start}`} dangerouslySetInnerHTML={{ __html: renderKatex('\\dots', false) }} />,
      );
    } else if (
      /^\{[a-zA-Z0-9_(),\s]+\}$/.test(token) &&
      !token.includes('_') &&
      !token.includes(',')
    ) {
      out.push(<span key={`${keyPrefix}-raw-${start}`}>{token}</span>);
    } else {
      const expr = token.startsWith('{') && token.endsWith('}')
        ? `\\{${normalizeAsciiMath(token.slice(1, -1))}\\}`
        : normalizeAsciiMath(token);
      out.push(
        <span
          key={`${keyPrefix}-a-${start}`}
          className="inline-math"
          dangerouslySetInnerHTML={{ __html: renderKatex(expr, false) }}
        />,
      );
    }
    last = start + token.length;
  }

  if (last < segment.length) {
    out.push(<span key={`${keyPrefix}-end-${last}`}>{segment.slice(last)}</span>);
  }
  return out;
}

export function MathInline({ text }: { text: string }) {
  if (!text) return null;
  return <>{renderAsciiInline(text, 'mi')}</>;
}

/**
 * Renders multi-paragraph competitive programming statements with proper:
 * - paragraph spacing
 * - semantic bullet lists (lines starting with "- " or "* ")
 * - KaTeX math for both LaTeX ($...$, $$...$$) and raw ASCII (a_1 <= a_2 <= ... <= a_n, 10^9, i_(k-1))
 * - crisp inline code spans for snake_case identifiers and assignments
 */
export function MathProse({ text }: { text: string }) {
  if (!text) return null;
  const blocks = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);

  return (
    <>
      {blocks.map((block, bIdx) => {
        // Standalone display math block
        if (block.startsWith('$$') && block.endsWith('$$') && block.length > 4) {
          return (
            <div
              key={`b-${bIdx}`}
              dangerouslySetInnerHTML={{ __html: renderKatex(block.slice(2, -2).trim(), true) }}
            />
          );
        }

        const lines = block.split('\n');
        const listStartIdx = lines.findIndex((l) => /^\s*[-*]\s+/.test(l));

        if (listStartIdx === -1) {
          return (
            <p key={`b-${bIdx}`}>
              {renderAsciiInline(lines.join(' '), `p-${bIdx}`)}
            </p>
          );
        }

        // Mixed intro lines + bullet list
        const intro = lines.slice(0, listStartIdx).join(' ').trim();
        const items: string[] = [];
        const outroLines: string[] = [];
        let inList = true;
        for (const line of lines.slice(listStartIdx)) {
          if (inList && /^\s*[-*]\s+/.test(line)) {
            items.push(line.replace(/^\s*[-*]\s+/, '').trim());
          } else if (inList && line.trim() && items.length > 0 && !/^\s*[A-Z]/.test(line)) {
            items[items.length - 1] += ` ${line.trim()}`;
          } else {
            inList = false;
            if (line.trim()) outroLines.push(line.trim());
          }
        }

        return (
          <div key={`b-${bIdx}`}>
            {intro && <p>{renderAsciiInline(intro, `pi-${bIdx}`)}</p>}
            {items.length > 0 && (
              <ul>
                {items.map((item, iIdx) => (
                  <li key={`li-${bIdx}-${iIdx}`}>
                    {renderAsciiInline(item, `li-${bIdx}-${iIdx}`)}
                  </li>
                ))}
              </ul>
            )}
            {outroLines.length > 0 && (
              <p>{renderAsciiInline(outroLines.join(' '), `po-${bIdx}`)}</p>
            )}
          </div>
        );
      })}
    </>
  );
}

/**
 * Renders newline-separated constraint lines as crisp, scannable rows with KaTeX math.
 */
export function ConstraintsList({ text }: { text: string }) {
  const lines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  return (
    <ul className="!m-0 !list-none divide-y divide-[var(--border-subtle)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface-0)] !p-0">
      {lines.map((line, idx) => (
        <li
          key={idx}
          className="!m-0 px-3.5 py-2 text-[13.5px] leading-6 text-[var(--text-prose)]"
        >
          {renderAsciiInline(line.replace(/^[-*]\s+/, ''), `con-${idx}`)}
        </li>
      ))}
    </ul>
  );
}
