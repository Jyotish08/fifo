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
  s = s.replace(/\s*<=\s*/g, ' \\le ');
  s = s.replace(/\s*>=\s*/g, ' \\ge ');
  s = s.replace(/\s*!=\s*/g, ' \\ne ');
  s = s.replace(/\s*\*\s*/g, ' \\cdot ');
  s = s.replace(/\.\.\./g, '\\dots');
  // Subtle visual grouping for large bare integers (>= 5 digits)
  s = s.replace(/\b(\d{1,3})(\d{3})(\d{3})\b/g, '$1\\,$2\\,$3');
  s = s.replace(/\b(\d{1,3})(\d{3})\b/g, (_, a: string, b: string) =>
    a.length + b.length >= 5 ? `${a}\\,${b}` : `${a}${b}`,
  );
  return s;
}

// Single strict math operand:
// - single letter variable optionally with subscript/exponent: n, k, a_1, a_i, i_j, i_(k-1), x^2
// - integer or power of 10: 1, 200000, 10^9, 2 * 10^5
const VAR = `(?:[a-zA-Z](?:_\\([^)]+\\)|_[a-zA-Z0-9]+|\\^\\{[^}]+\\}|\\^\\d+)?(?![a-zA-Z0-9_]))`;
const NUM = `(?:\\d+(?:\\s*\\*\\s*10\\^\\d+|\\^(?:\\([^)]+\\)|\\{[^}]+\\}|\\d+))?)`;
const ATOM = `(?:${VAR}|${NUM})`;

// IMPORTANT: Every alternative starts and ends on a clean token boundary so English words
// ("non-decreasing", "space-separated", "must be <= s", "output -1", "new_a[i_2]") are NEVER split mid-word.
const INLINE_TOKEN_RE = new RegExp(
  [
    // 1. Explicit display/inline LaTeX
    `\\$\\$[\\s\\S]+?\\$\\$`,
    `\\$[^$\\n]+?\\$`,
    // 2. Explicit inline code
    '`[^`\\n]+`',
    // 3. Multi-letter snake_case identifiers / array assignments (e.g. new_a[i_2] = old_a[i_1])
    `\\b[a-z]{2,}_[a-z0-9_]+(?:\\[[^\\]]+\\])?(?:\\s*=\\s*[a-z]{2,}_[a-z0-9_]+(?:\\[[^\\]]+\\])?)?`,
    // 4. Braced math sets containing subscripts or commas (e.g. {x_i, y_i})
    `\\{${ATOM}(?:\\s*,\\s*${ATOM})+\\}`,
    // 5. Inequalities & equality chains including ellipsis (e.g. a_1 <= a_2 <= ... <= a_n, x_i != y_i)
    `(?<![a-zA-Z0-9_])${ATOM}(?:\\s+(?:<=|>=|!=|<|>|=)\\s+(?:${ATOM}|\\.\\.\\.))+(?![a-zA-Z0-9_])`,
    // 6. Simple arithmetic expressions with spaces around + or * (e.g. "2 * q", "k + 1") — NOT hyphenated words
    `(?<![a-zA-Z0-9_])${ATOM}(?:\\s+(?:\\+|\\*)\\s+${ATOM})+(?![a-zA-Z0-9_])`,
    // 7. Standalone comparison followed by math operand (e.g. "<= s" in "must be <= s")
    `(?:<=|>=|!=)\\s+${ATOM}(?![a-zA-Z0-9_])`,
    // 8. Standalone subscripted variable (e.g. a_i, i_(k-1), x_i) or power (10^9, 2 * 10^5)
    `(?<![a-zA-Z0-9_])(?:[a-zA-Z]_\\([^)]+\\)|[a-zA-Z]_[a-zA-Z0-9]+|\\d+\\s*\\*\\s*10\\^\\d+|\\d+\\^(?:\\([^)]+\\)|\\{[^}]+\\}|\\d+))(?![a-zA-Z0-9_])`,
    // 9. Standalone math ellipsis separated by whitespace/punctuation
    `(?<=\\s|\\(|,)\\.{3}(?=\\s|\\)|,|$)`,
  ].join('|'),
  'g',
);

// Extra safety guard for English prepositions/verbs that appear before standalone <= / >= / =
const ENGLISH_BEFORE_CMP = /\b(?:be|is|are|was|were|to|at|of|in|by|or|and|with|for|than|from|have|has|had|must|can|will|not|output|print|return)\s*$/i;

function renderAsciiInline(segment: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;

  for (const match of segment.matchAll(INLINE_TOKEN_RE)) {
    const token = match[0];
    const start = match.index ?? 0;

    // Never swallow a plain English word as the left side of a comparison (e.g. "must be <= s")
    const before = segment.slice(0, start);
    if (/^[a-zA-Z]+\s+(?:<=|>=|!=|<|>|=)/.test(token) && token.match(/^[a-zA-Z]+/)![0].length > 1) {
      // Multi-letter word matched shouldn't happen due to VAR, but guard anyway
      continue;
    }
    if (/^[a-zA-Z]\s*$/.test(token) && ENGLISH_BEFORE_CMP.test(before + token)) {
      continue;
    }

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
    } else if (/^[a-z]+_[a-z0-9_]+/.test(token)) {
      // Keep snake_case identifiers & assignments as crisp inline code
      out.push(<code key={`${keyPrefix}-code-${start}`}>{token}</code>);
    } else if (token === '...') {
      out.push(
        <span
          key={`${keyPrefix}-ell-${start}`}
          dangerouslySetInnerHTML={{ __html: renderKatex('\\dots', false) }}
        />,
      );
    } else {
      const expr =
        token.startsWith('{') && token.endsWith('}')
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
