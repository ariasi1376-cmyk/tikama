import React, { useMemo } from 'react';
import { RichTextStyle } from '../types/tikama';

interface RichContentRendererProps {
  html?: string | null;
  fallbackText?: string | null;
  styleConfig?: RichTextStyle | string | null;
  className?: string;
}

const ALLOWED_TAGS = new Set([
  'p',
  'div',
  'br',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'strike',
  'del',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'blockquote',
  'hr',
  'a',
  'img',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'sub',
  'sup',
]);

const BLOCK_SPACING_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'table']);

function parseStyleConfig(styleConfig?: RichTextStyle | string | null): RichTextStyle {
  if (!styleConfig) return {};
  if (typeof styleConfig === 'string') {
    try {
      const parsed = JSON.parse(styleConfig);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return styleConfig;
}

function isSafeUrl(url: string, allowDataImage = false): boolean {
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/')) return true;
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:') || lower.startsWith('tel:')) {
    return true;
  }
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(trimmed)) {
    return true;
  }
  return false;
}

function parseSafeInlineStyle(rawStyle: string | null): React.CSSProperties | undefined {
  if (!rawStyle) return undefined;
  const out: React.CSSProperties = {};
  const parts = rawStyle.split(';');
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!prop || !val) continue;
    if (/expression|javascript:|vbscript:|url\s*\(/i.test(val)) continue;

    switch (prop) {
      case 'color':
        out.color = val;
        break;
      case 'background-color':
        out.backgroundColor = val;
        break;
      case 'font-size':
        out.fontSize = val;
        break;
      case 'font-family':
        out.fontFamily = val;
        break;
      case 'font-weight':
        out.fontWeight = val as React.CSSProperties['fontWeight'];
        break;
      case 'font-style':
        out.fontStyle = val as React.CSSProperties['fontStyle'];
        break;
      case 'text-decoration':
        out.textDecoration = val;
        break;
      case 'text-align':
        if (['right', 'left', 'center', 'justify', 'start', 'end'].includes(val.toLowerCase())) {
          out.textAlign = val.toLowerCase() as React.CSSProperties['textAlign'];
        }
        break;
      case 'line-height':
        out.lineHeight = val;
        break;
      case 'margin-top':
        out.marginTop = val;
        break;
      case 'margin-bottom':
        out.marginBottom = val;
        break;
      case 'padding':
        out.padding = val;
        break;
      case 'padding-right':
        out.paddingRight = val;
        break;
      case 'padding-left':
        out.paddingLeft = val;
        break;
      case 'direction':
        if (val.toLowerCase() === 'rtl' || val.toLowerCase() === 'ltr') {
          out.direction = val.toLowerCase() as 'rtl' | 'ltr';
        }
        break;
      case 'border-radius':
        out.borderRadius = val;
        break;
      case 'width':
        out.width = val;
        break;
      case 'max-width':
        out.maxWidth = val;
        break;
      default:
        break;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function getTagClassName(tag: string): string | undefined {
  switch (tag) {
    case 'h1':
      return 'text-2xl font-black leading-snug mt-4 mb-2';
    case 'h2':
      return 'text-xl font-extrabold leading-snug mt-4 mb-2';
    case 'h3':
      return 'text-lg font-bold leading-snug mt-3 mb-1.5';
    case 'h4':
      return 'text-base font-bold leading-snug mt-2.5 mb-1';
    case 'ul':
      return 'list-disc pr-6 space-y-1.5 my-2';
    case 'ol':
      return 'list-decimal pr-6 space-y-1.5 my-2';
    case 'li':
      return 'leading-relaxed';
    case 'blockquote':
      return 'border-r-4 border-rose-500 bg-rose-50/50 dark:bg-rose-500/10 pr-4 pl-3 py-2.5 my-3 rounded-l-xl text-slate-700 dark:text-slate-200';
    case 'hr':
      return 'my-4 border-t border-slate-200 dark:border-white/15';
    case 'a':
      return 'text-rose-600 dark:text-rose-400 underline decoration-rose-300 dark:decoration-rose-500/50 underline-offset-4 hover:text-rose-700 font-medium';
    case 'img':
      return 'max-w-full h-auto rounded-xl my-3 border border-slate-200/80 dark:border-white/10 shadow-xs object-contain';
    case 'table':
      return 'w-full border-collapse my-4 text-sm border border-slate-200 dark:border-white/15 rounded-xl overflow-hidden';
    case 'th':
      return 'border border-slate-200 dark:border-white/15 bg-slate-100 dark:bg-white/5 px-3 py-2 font-bold text-right text-slate-800 dark:text-slate-100';
    case 'td':
      return 'border border-slate-200 dark:border-white/15 px-3 py-2 text-right text-slate-700 dark:text-slate-300';
    default:
      return undefined;
  }
}

export function hasVisibleRichText(html?: string | null, fallbackText?: string | null): boolean {
  const rawHtml = (html || '').trim();
  if (rawHtml) {
    if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
      const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
      if (doc.body.querySelector('img, table, hr')) return true;
      const cleanText = (doc.body.textContent || '').replace(/[\u00A0\u200B-\u200D\uFEFF\s]+/g, '');
      if (cleanText.length > 0) return true;
    } else {
      if (/<(img|table|hr)\b/i.test(rawHtml)) return true;
      const stripped = rawHtml
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/[\u00A0\u200B-\u200D\uFEFF\s]+/g, '');
      if (stripped.length > 0) return true;
    }
  }
  const plain = (fallbackText || '').replace(/[\u00A0\u200B-\u200D\uFEFF\s]+/g, '');
  return plain.length > 0;
}

function renderDomNode(node: ChildNode, key: string, paragraphGap: number, depth: number): React.ReactNode {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (tag === 'script' || tag === 'style' || tag === 'iframe' || tag === 'object' || tag === 'embed' || tag === 'svg') {
    return null;
  }

  const childNodes = Array.from(el.childNodes)
    .map((child, idx) => renderDomNode(child, `${key}-${idx}`, paragraphGap, depth + 1))
    .filter((c) => c !== null && c !== undefined);

  if (!ALLOWED_TAGS.has(tag)) {
    return childNodes.length > 0 ? React.createElement(React.Fragment, { key }, ...childNodes) : null;
  }

  if (tag === 'br') {
    return React.createElement('br', { key });
  }
  if (tag === 'hr') {
    return React.createElement('hr', { key, className: getTagClassName('hr') });
  }

  const props: Record<string, unknown> = { key };
  const className = getTagClassName(tag);
  if (className) props.className = className;

  const inlineStyle = parseSafeInlineStyle(el.getAttribute('style')) || {};
  const dirAttr = el.getAttribute('dir');
  if (dirAttr === 'rtl' || dirAttr === 'ltr') {
    props.dir = dirAttr;
  }

  if (depth === 0 && BLOCK_SPACING_TAGS.has(tag) && !inlineStyle.marginBottom) {
    inlineStyle.marginBottom = `${paragraphGap}px`;
  }

  // Preserve empty paragraphs created via Enter so vertical line breaks stay visible
  const isEmptyParagraph =
    (tag === 'p' || tag === 'div') &&
    (childNodes.length === 0 ||
      (childNodes.length === 1 && typeof childNodes[0] === 'string' && childNodes[0].trim() === ''));

  if (isEmptyParagraph) {
    inlineStyle.minHeight = '1.2em';
  }

  if (Object.keys(inlineStyle).length > 0) {
    props.style = inlineStyle;
  }

  if (tag === 'a') {
    const href = el.getAttribute('href') || '';
    if (!isSafeUrl(href, false)) {
      return React.createElement('span', { key, style: inlineStyle }, ...childNodes);
    }
    props.href = href;
    if (href.startsWith('http://') || href.startsWith('https://')) {
      props.target = '_blank';
      props.rel = 'noopener noreferrer';
    }
  } else if (tag === 'img') {
    const src = el.getAttribute('src') || '';
    if (!isSafeUrl(src, true)) return null;
    props.src = src;
    props.alt = el.getAttribute('alt') || 'تصویر محتوا';
    props.loading = 'lazy';
    return React.createElement('img', props);
  } else if (tag === 'td' || tag === 'th') {
    const colSpan = Number(el.getAttribute('colspan'));
    const rowSpan = Number(el.getAttribute('rowspan'));
    if (colSpan > 1 && colSpan <= 20) props.colSpan = colSpan;
    if (rowSpan > 1 && rowSpan <= 50) props.rowSpan = rowSpan;
  }

  if (isEmptyParagraph) {
    return React.createElement(tag, props, React.createElement('br'));
  }

  if (tag === 'table') {
    return React.createElement(
      'div',
      { key: `${key}-wrap`, className: 'overflow-x-auto my-3' },
      React.createElement('table', props, ...childNodes)
    );
  }

  return React.createElement(tag, props, ...childNodes);
}

export const RichContentRenderer: React.FC<RichContentRendererProps> = ({
  html,
  fallbackText,
  styleConfig,
  className = '',
}) => {
  const styleCfg = useMemo(() => parseStyleConfig(styleConfig), [styleConfig]);
  const paragraphGap = typeof styleCfg.paragraph_gap === 'number' ? styleCfg.paragraph_gap : 10;

  const renderedNodes = useMemo(() => {
    if (!hasVisibleRichText(html, fallbackText)) return [];
    const rawHtml = (html || '').trim();
    if (rawHtml) {
      if (typeof window !== 'undefined' && typeof DOMParser !== 'undefined') {
        const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
        return Array.from(doc.body.childNodes)
          .map((node, idx) => renderDomNode(node, `rc-${idx}`, paragraphGap, 0))
          .filter((n) => n !== null && n !== undefined);
      }
      return [React.createElement('p', { key: 'ssr-text' }, fallbackText || '')];
    }

    const plain = (fallbackText || '').trim();
    if (!plain) return [];
    return plain.split('\n').map((line, idx) =>
      line.trim() === '' ? (
        <p key={`pl-${idx}`} style={{ marginBottom: `${paragraphGap}px`, minHeight: '1.1em' }}>
          <br />
        </p>
      ) : (
        <p key={`pl-${idx}`} style={{ marginBottom: `${paragraphGap}px` }}>
          {line}
        </p>
      )
    );
  }, [html, fallbackText, paragraphGap]);

  if (renderedNodes.length === 0) return null;

  const modeClasses: Record<string, string> = {
    plain: '',
    card: 'rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs',
    bordered: 'rounded-2xl border-2 border-slate-200 p-5',
    tinted: 'rounded-2xl border border-slate-200/70 bg-slate-50/90 p-5',
  };

  const containerStyle: React.CSSProperties = {
    color: styleCfg.text_color || undefined,
    backgroundColor:
      styleCfg.bg_color && styleCfg.bg_color !== 'transparent' ? styleCfg.bg_color : undefined,
    fontSize: styleCfg.font_size ? `${styleCfg.font_size}px` : undefined,
    fontFamily: styleCfg.font_family || undefined,
    lineHeight: styleCfg.line_height || 1.9,
    textAlign: styleCfg.text_align || undefined,
    wordBreak: 'break-word',
  };

  const modeClass = modeClasses[styleCfg.display_mode || 'plain'] || '';

  return (
    <div
      dir="rtl"
      style={containerStyle}
      className={`tikama-rich-content [&>*:last-child]:mb-0 ${modeClass} ${className}`.trim()}
    >
      {renderedNodes}
    </div>
  );
};
