import { Check, Copy } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import type { AppLanguage } from '../lib/i18n';
import { copyTextToClipboard } from '../lib/platform';

interface MarkdownMessageProps {
  content: string;
  inlineOnly?: boolean;
  language?: AppLanguage;
}

function isSafeUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Pure React inline Markdown parser (XSS-safe, zero dangerouslySetInnerHTML).
 * Supports: `code`, ***bold italic***, **bold**, __bold__, *italic*, _italic_,
 * ~~strikethrough~~, and safe http(s) [links](url).
 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern =
    /(`[^`\n]+`|\*\*\*[^*\n]+\*\*\*|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|(?<![\w])_[^_\n]+_(?![\w])|\[[^\]\n]+\]\([^)\s]+\))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    const key = `${keyPrefix}-${tokenIdx++}`;

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-slate-200/80 px-1.5 py-0.5 font-mono text-[0.88em] text-slate-900 dark:bg-white/[0.12] dark:text-neutral-100"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('***') && token.endsWith('***') && token.length >= 6) {
      nodes.push(
        <strong key={key} className="font-semibold italic text-slate-950 dark:text-white">
          {renderInline(token.slice(3, -3), key)}
        </strong>
      );
    } else if (
      ((token.startsWith('**') && token.endsWith('**')) ||
        (token.startsWith('__') && token.endsWith('__'))) &&
      token.length >= 4
    ) {
      nodes.push(
        <strong key={key} className="font-semibold text-slate-950 dark:text-white">
          {renderInline(token.slice(2, -2), key)}
        </strong>
      );
    } else if (token.startsWith('~~') && token.endsWith('~~') && token.length >= 4) {
      nodes.push(
        <del key={key} className="line-through opacity-75">
          {renderInline(token.slice(2, -2), key)}
        </del>
      );
    } else if (
      ((token.startsWith('*') && token.endsWith('*')) ||
        (token.startsWith('_') && token.endsWith('_'))) &&
      token.length >= 2
    ) {
      nodes.push(
        <em key={key} className="italic">
          {renderInline(token.slice(1, -1), key)}
        </em>
      );
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      if (linkMatch && isSafeUrl(linkMatch[2])) {
        nodes.push(
          <a
            key={key}
            href={linkMatch[2].trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-slate-400 underline-offset-2 transition-colors hover:text-slate-950 hover:decoration-slate-900 dark:decoration-neutral-500 dark:hover:text-white dark:hover:decoration-white"
          >
            {renderInline(linkMatch[1], key)}
          </a>
        );
      } else {
        nodes.push(token);
      }
    } else {
      nodes.push(token);
    }

    lastIndex = pattern.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

function CodeBlock({
  language,
  code,
  uiLanguage = 'en',
}: {
  language: string;
  code: string;
  uiLanguage?: AppLanguage;
}) {
  const [copied, setCopied] = useState(false);
  const copyLabel = uiLanguage === 'ru' ? 'Копировать' : 'Copy';
  const copiedLabel = uiLanguage === 'ru' ? 'Скопировано' : 'Copied';

  async function handleCopy() {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-neutral-100 dark:border-white/[0.12] dark:bg-black/80">
      <div className="flex items-center justify-between gap-2 border-b border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-[11px] text-neutral-400">
        <span className="truncate font-mono lowercase">{language || 'code'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={copied ? copiedLabel : copyLabel}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
            copied
              ? 'border-white/30 bg-white/15 text-white'
              : 'border-white/[0.12] bg-white/[0.05] text-neutral-200 hover:border-white/25 hover:bg-white/[0.12] hover:text-white'
          }`}
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? copiedLabel : copyLabel}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
}

interface ListItem {
  indent: number;
  text: string;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  return /^\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed) || /^\|?\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

export function MarkdownMessage({
  content,
  inlineOnly = false,
  language = 'en',
}: MarkdownMessageProps) {
  if (!content) return null;

  if (inlineOnly) {
    const lines = content.replace(/\r\n/g, '\n').split('\n');
    return (
      <span>
        {lines.map((line, i) => (
          <Fragment key={i}>
            {i > 0 && <br />}
            {renderInline(line.replace(/^#{1,6}\s+/, ''), `il-${i}`)}
          </Fragment>
        ))}
      </span>
    );
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Fenced code block (``` or ~~~, including up to 3 leading spaces)
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})([^\s`~]*)\s*$/.exec(line);
    if (fenceMatch) {
      const fenceChar = fenceMatch[1][0];
      const fenceLen = fenceMatch[1].length;
      const closeRe = new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}\\s*$`);
      const lang = fenceMatch[2] || '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !closeRe.test(lines[i])) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push(
        <CodeBlock
          key={`b-${blocks.length}`}
          language={lang}
          code={codeLines.join('\n')}
          uiLanguage={language}
        />
      );
      continue;
    }

    // Horizontal rule
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      blocks.push(
        <hr key={`b-${blocks.length}`} className="my-2.5 border-slate-200 dark:border-white/[0.12]" />
      );
      i += 1;
      continue;
    }

    // ATX Heading (# to ####)
    const headingMatch = /^(#{1,4})\s+(.+?)\s*#*$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      const key = `b-${blocks.length}`;
      const sizeClass =
        level === 1
          ? 'text-lg font-semibold tracking-tight text-slate-950 dark:text-white mt-1'
          : level === 2
            ? 'text-base font-semibold tracking-tight text-slate-950 dark:text-white mt-1'
            : level === 3
              ? 'text-sm font-semibold text-slate-950 dark:text-white mt-0.5'
              : 'text-sm font-medium text-slate-900 dark:text-neutral-100';
      blocks.push(
        <div key={key} className={sizeClass}>
          {renderInline(text, key)}
        </div>
      );
      i += 1;
      continue;
    }

    // Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines: string[] = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ''));
        i += 1;
      }
      const key = `b-${blocks.length}`;
      blocks.push(
        <blockquote
          key={key}
          className="border-l-2 border-slate-300 pl-3 italic text-slate-600 dark:border-white/25 dark:text-neutral-300"
        >
          {quoteLines.map((ql, idx) => (
            <Fragment key={idx}>
              {idx > 0 && <br />}
              {renderInline(ql, `${key}-${idx}`)}
            </Fragment>
          ))}
        </blockquote>
      );
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const key = `b-${blocks.length}`;
      blocks.push(
        <div
          key={key}
          className="my-1.5 overflow-x-auto rounded-xl border border-slate-200 dark:border-white/[0.12]"
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-100/80 dark:border-white/[0.12] dark:bg-white/[0.06]">
                {headers.map((h, ci) => (
                  <th key={ci} className="px-3 py-2 font-semibold text-slate-900 dark:text-white">
                    {renderInline(h, `${key}-h-${ci}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, ri) => (
                <tr
                  key={ri}
                  className="border-b border-slate-100 last:border-b-0 dark:border-white/[0.06]"
                >
                  {headers.map((_, ci) => (
                    <td key={ci} className="px-3 py-1.5 text-slate-700 dark:text-neutral-200">
                      {renderInline(row[ci] ?? '', `${key}-r-${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Unordered list (supports basic indentation)
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: ListItem[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const m = /^(\s*)[-*+]\s+(.*)$/.exec(lines[i]);
        if (m) {
          items.push({
            indent: Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)),
            text: m[2],
          });
        }
        i += 1;
      }
      const key = `b-${blocks.length}`;
      blocks.push(
        <ul key={key} className="list-disc space-y-1 pl-5 marker:text-slate-400 dark:marker:text-neutral-500">
          {items.map((item, idx) => (
            <li
              key={idx}
              className="leading-relaxed"
              style={item.indent > 0 ? { marginLeft: `${item.indent * 16}px` } : undefined}
            >
              {renderInline(item.text, `${key}-${idx}`)}
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items: ListItem[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) {
        const m = /^(\s*)\d+[.)]\s+(.*)$/.exec(lines[i]);
        if (m) {
          items.push({
            indent: Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)),
            text: m[2],
          });
        }
        i += 1;
      }
      const key = `b-${blocks.length}`;
      blocks.push(
        <ol
          key={key}
          className="list-decimal space-y-1 pl-5 marker:text-slate-500 dark:marker:text-neutral-400"
        >
          {items.map((item, idx) => (
            <li
              key={idx}
              className="leading-relaxed"
              style={item.indent > 0 ? { marginLeft: `${item.indent * 16}px` } : undefined}
            >
              {renderInline(item.text, `${key}-${idx}`)}
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Paragraph (gather until blank line or block starter)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^ {0,3}(?:`{3,}|~{3,})/.test(lines[i]) &&
      !/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(lines[i]) &&
      !/^#{1,4}\s+/.test(lines[i]) &&
      !/^\s*>\s?/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+[.)]\s+/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }

    const key = `b-${blocks.length}`;
    blocks.push(
      <p key={key} className="leading-relaxed">
        {paraLines.map((pl, idx) => (
          <Fragment key={idx}>
            {idx > 0 && <br />}
            {renderInline(pl, `${key}-${idx}`)}
          </Fragment>
        ))}
      </p>
    );
  }

  return <div className="space-y-2.5 break-words">{blocks}</div>;
}
