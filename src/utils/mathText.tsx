import { memo, type ReactNode } from 'react';
import katex from 'katex';

function renderKatex(expr: string, displayMode = false): string {
  return katex.renderToString(expr, {
    displayMode,
    throwOnError: false,
    output: 'html',
    strict: false,
  });
}

function escapeMathText(text: string): string {
  return text
    .replace(/[\\{}]/g, (char) => {
      if (char === '\\') return '\\textbackslash{}';
      return `\\${char}`;
    })
    .replace(/_/g, '\\_');
}

function normalizeAsciiMath(raw: string): string {
  let s = raw.trim();
  // Convert scientific e-notation like 1e9 -> 10^{9}, -1e9 -> -10^{9}, 2e5 -> 2 \cdot 10^{5}
  s = s.replace(
    /(?<![a-zA-Z0-9_])(-?\d+)[eE]([+-]?\d+)(?![a-zA-Z0-9_])/g,
    (_, mantissa: string, exp: string) => {
      const cleanExp = exp.replace(/^\+/, '');
      if (mantissa === '1') return `10^{${cleanExp}}`;
      if (mantissa === '-1') return `-10^{${cleanExp}}`;
      return `${mantissa} \\cdot 10^{${cleanExp}}`;
    },
  );
  // Format dotted identifiers like nums.length -> \text{nums.length}
  s = s.replace(
    /(?<![a-zA-Z0-9_\\])([a-zA-Z][a-zA-Z0-9_]*\.[a-zA-Z][a-zA-Z0-9_]*)(?![a-zA-Z0-9_])/g,
    (_, ident: string) => `\\text{${escapeMathText(ident)}}`,
  );
  // Format indexed identifiers like nums[i] -> \text{nums}[i], ans[child] -> \text{ans}[\text{child}]
  s = s.replace(
    /(?<![a-zA-Z0-9_\\])([a-zA-Z][a-zA-Z0-9_]*)((?:\[[^\]\n]+\])+)/g,
    (_, name: string, brackets: string) => {
      const formattedName = name.length > 1 ? `\\text{${escapeMathText(name)}}` : name;
      const formattedBrackets = brackets.replace(/\[([^\]\n]+)\]/g, (__, inner: string) => {
        const formattedInner = inner.replace(
          /(?<![a-zA-Z0-9_\\])([a-zA-Z]{2,}[a-zA-Z0-9_]*)(?![a-zA-Z0-9_])/g,
          (word: string) => `\\text{${escapeMathText(word)}}`,
        );
        return `[${formattedInner}]`;
      });
      return `${formattedName}${formattedBrackets}`;
    },
  );
  // Format multi-letter identifiers inside pipes like |nums| -> |\text{nums}|
  s = s.replace(
    /\|([a-zA-Z]{2,}[a-zA-Z0-9_]*)\|/g,
    (_, name: string) => `|\\text{${escapeMathText(name)}}|`
  );
  // Convert parenthesized subscripts like i_(k-1) -> i_{k-1}
  s = s.replace(/([a-zA-Z])_\(([^)]+)\)/g, '$1_{$2}');
  // Convert negative/parenthesized exponents like 10^-5 -> 10^{-5}, 10^(9) -> 10^{9}
  s = s.replace(/\^(-?\d+)(?!\})/g, '^{$1}');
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

// Strict math atom:
// - optional unary minus directly before a number or variable (e.g. -10^5, -1, -1e9)
// - pipe-delimited length atom: |s|, |t|, |a_i|
// - dotted or indexed identifier: nums.length, nums[i]
// - function call on single letter variable: h(x), f(n)
// - variable with optional subscript/exponent: a_1, a_i, i_j, i_(k-1), x^2, A, B, C
// - numeric literal with optional scientific e-notation or exponent: 10^9, 10^-5, 2*10^5, 2e5, -1e9
const VAR = `(?:\\|[a-zA-Z][a-zA-Z0-9_]*\\||[a-zA-Z][a-zA-Z0-9_]*\\.[a-zA-Z][a-zA-Z0-9_]*(?![a-zA-Z0-9_])|[a-zA-Z][a-zA-Z0-9_]*(?:\\[[a-zA-Z0-9_,+\\-\\s]+\\])+|[a-zA-Z](?:\\([a-zA-Z0-9,+-]+\\)|_\\([^)]+\\)|_[a-zA-Z0-9]+|\\^\\{[^}]+\\}|\\^-?\\d+)?(?![a-zA-Z0-9_]))`;
const NUM = `(?:-?\\d+(?:[eE][+-]?\\d+|\\s*\\*\\s*10\\^-?\\d+|\\^(?:\\([^)]+\\)|\\{[^}]+\\}|-?\\d+))?)`;
const ATOM = `(?:${NUM}|${VAR})`;
const OP = `(?:<=|>=|!=|<|>|=|\\+|-|\\*)`;
// Inside polynomial/equation expressions, allow tight operators like A*x^2, 4*A*C, B^2-4*A*C, n-1
const TERM = `(?:${ATOM}(?:(?:\\s*\\*\\s*|[+-])${ATOM})*)`;

const INLINE_TOKEN_RE = new RegExp(
  [
    // 1. Explicit display/inline LaTeX
    `\\$\\$[\\s\\S]+?\\$\\$`,
    `\\$[^$\\n]+?\\$`,
    // 2. Explicit Markdown bold (**text**) and inline code
    `\\*\\*[^*\\n]+\\*\\*`,
    '`[^`\\n]+`',
    // 3. Multi-letter snake_case identifiers / array assignments (e.g. new_a[i_2] = old_a[i_1])
    `\\b[a-z]{2,}_[a-z0-9_]+(?:\\[[^\\]]+\\])?(?:\\s*=\\s*[a-z]{2,}_[a-z0-9_]+(?:\\[[^\\]]+\\])?)?`,
    // 4. Braced math sets containing subscripts or commas (e.g. {x_i, y_i})
    `\\{${ATOM}(?:\\s*,\\s*${ATOM})+\\}`,
    // 5. Full equations / polynomials / inequality chains
    `(?<![a-zA-Z0-9_])${TERM}(?:\\s*,\\s*${TERM})*(?:\\s+${OP}\\s+(?:${TERM}|\\.\\.\\.)(?:\\s*,\\s*${TERM})*)+(?![a-zA-Z0-9_])`,
    // 6. Tight polynomial/product terms without surrounding '=' (e.g. A*x^2, 4*A*C, 2*q)
    `(?<![a-zA-Z0-9_])${ATOM}(?:\\s*\\*\\s*${ATOM})+(?![a-zA-Z0-9_])`,
    // 7. Standalone comparison followed by math operand (e.g. "<= s" in "must be <= s")
    `(?:<=|>=|!=)\\s+${ATOM}(?![a-zA-Z0-9_])`,
    // 8. Standalone subscripted variable (a_i, i_1, i_(k-1)), power (10^-5, 10^9, x^2, B^2), or scientific notation (2e5, -1e9)
    `(?<![a-zA-Z0-9_])(?:[a-zA-Z]_\\([^)]+\\)|[a-zA-Z]_[a-zA-Z0-9]+|[a-zA-Z]\\^(?:\\([^)]+\\)|\\{[^}]+\\}|-?\\d+)|-?\\d+\\^(?:\\([^)]+\\)|\\{[^}]+\\}|-?\\d+)|-?\\d+[eE][+-]?\\d+)(?![a-zA-Z0-9_])`,
    // 9. Standalone function notation h(x)
    `(?<![a-zA-Z0-9_])[a-zA-Z]\\([a-zA-Z]\\)(?![a-zA-Z0-9_])`,
    // 10. Standalone math ellipsis separated by whitespace/punctuation
    `(?<=\\s|\\(|,)\\.{3}(?=\\s|\\)|,|$)`,
  ].join('|'),
  'g',
);

function renderAsciiInline(segment: string, keyPrefix: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;

  for (const match of segment.matchAll(INLINE_TOKEN_RE)) {
    const token = match[0];
    const start = match.index ?? 0;

    if (/^[a-zA-Z]+-[a-zA-Z]+$/.test(token)) continue;
    if (/^-\d+$/.test(token) && start > 0 && /[a-zA-Z]/.test(segment[start - 1])) continue;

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
    } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      out.push(
        <strong key={`${keyPrefix}-b-${start}`} className="font-semibold text-[var(--text)]">
          {renderAsciiInline(token.slice(2, -2), `${keyPrefix}-bi-${start}`)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      out.push(<code key={`${keyPrefix}-c-${start}`}>{token.slice(1, -1)}</code>);
    } else if (/^[a-z]{2,}_[a-z0-9_]+/.test(token)) {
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

export const MathInline = memo(function MathInline({ text }: { text: string }) {
  if (!text) return null;
  return <>{renderAsciiInline(text, 'mi')}</>;
});

const MARKDOWN_HEADING_LINE = /^(?:\*\*([^*\n]{1,40})\*\*:?|#{1,4}\s+(.+))$/;

/**
 * Renders multi-paragraph competitive programming statements with proper:
 * - paragraph spacing and centered equation lines (e.g. h(x) = A*x^2 + B*x + C)
 * - Markdown headings (**Input**, **Output**, **Constraints**, ### ...) and inline **bold**
 * - semantic bullet lists (lines starting with "- " or "* ")
 * - KaTeX math for both LaTeX ($...$, $$...$$) and ASCII (-10^5 <= A, B, C <= 10^5, 10^-5, B^2 - 4*A*C < 0)
 * - crisp inline code spans for multi-letter snake_case identifiers and assignments
 */
export const MathProse = memo(function MathProse({ text }: { text: string }) {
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

        // Promote standalone single-line ASCII equations like "h(x) = A*x^2 + B*x + C" to display math
        if (
          !block.includes('\n') &&
          block.length <= 64 &&
          /^[a-zA-Z](?:\([a-zA-Z0-9,\s]+\))?\s*=\s*[a-zA-Z0-9_^*+\-\s()]+$/.test(block) &&
          /[\^*]|=/.test(block) &&
          !block.includes(' is ') &&
          !block.includes(' the ')
        ) {
          return (
            <div
              key={`b-eq-${bIdx}`}
              dangerouslySetInnerHTML={{ __html: renderKatex(normalizeAsciiMath(block), true) }}
            />
          );
        }

        const lines = block.split('\n');
        const headingMatch = lines[0]?.trim().match(MARKDOWN_HEADING_LINE);
        const headingText = headingMatch ? (headingMatch[1] || headingMatch[2]).trim() : null;
        const bodyLines = headingText ? lines.slice(1) : lines;

        const listStartIdx = bodyLines.findIndex((l) => /^\s*[-*]\s+/.test(l));

        if (listStartIdx === -1) {
          const bodyText = bodyLines.join(' ').trim();
          return (
            <div key={`b-${bIdx}`}>
              {headingText && <h3>{headingText}</h3>}
              {bodyText && <p>{renderAsciiInline(bodyText, `p-${bIdx}`)}</p>}
            </div>
          );
        }

        const intro = bodyLines.slice(0, listStartIdx).join(' ').trim();
        const items: string[] = [];
        const outroLines: string[] = [];
        let inList = true;
        for (const line of bodyLines.slice(listStartIdx)) {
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
            {headingText && <h3>{headingText}</h3>}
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
});

function splitConstraintClauses(text: string): string[] {
  const normalized = text.replace(/\r\n/g, '\n');
  const clauses: string[] = [];
  let current = '';
  let inDisplayMath = false;
  let inInlineMath = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    const next = normalized[i + 1];

    if (ch === '\\' && next === '$') {
      current += '\\$';
      i++;
      continue;
    }

    if (!inInlineMath && ch === '$' && next === '$') {
      inDisplayMath = !inDisplayMath;
      current += '$$';
      i++;
      continue;
    }

    if (!inDisplayMath && ch === '$') {
      inInlineMath = !inInlineMath;
      current += '$';
      continue;
    }

    if (!inDisplayMath && ch === '\n') {
      inInlineMath = false;
      const trimmed = current.trim();
      if (trimmed) clauses.push(trimmed);
      current = '';
      continue;
    }

    if (!inDisplayMath && !inInlineMath && ch === ';') {
      const trimmed = current.trim();
      if (trimmed) clauses.push(trimmed);
      current = '';
      continue;
    }

    current += ch;
  }

  const trimmed = current.trim();
  if (trimmed) clauses.push(trimmed);
  return clauses;
}

/**
 * Renders newline- and semicolon-separated constraint clauses as crisp, scannable rows with KaTeX math.
 */
export const ConstraintsList = memo(function ConstraintsList({ text }: { text: string }) {
  const lines = splitConstraintClauses(text);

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
});
