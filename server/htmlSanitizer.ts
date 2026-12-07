/**
 * TIKAMA Strict Server-Side Rich Text HTML Sanitizer
 * Allows rich editorial formatting (paragraphs, line breaks, colors, highlights,
 * allowed fonts, sizes, alignment, lists, headings, links, images, tables)
 * while strictly blocking scripts, event handlers, unsafe URI schemes, and CSS injection.
 */

const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'div',
  'span',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'del',
  'strike',
  'ul',
  'ol',
  'li',
  'h1',
  'h2',
  'h3',
  'h4',
  'blockquote',
  'a',
  'img',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
  'hr',
  'font',
]);

const VOID_TAGS = new Set(['br', 'hr', 'img']);

const ALLOWED_FONT_FAMILIES = new Set([
  'vazirmatn',
  'vazir',
  'iransans',
  'yekan',
  'sahel',
  'shabnam',
  'tahoma',
  'sans-serif',
  'serif',
  'monospace',
]);

const ALLOWED_STYLE_PROPS = new Set([
  'color',
  'background-color',
  'background',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-align',
  'line-height',
  'margin',
  'margin-top',
  'margin-bottom',
  'padding',
  'border',
  'border-color',
  'border-radius',
  'width',
  'max-width',
]);

function isSafeUrl(raw: string, allowDataImage = false): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) {
    return !trimmed.startsWith('//');
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://') || lower.startsWith('mailto:') || lower.startsWith('tel:')) {
    return true;
  }
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function sanitizeStyleAttribute(styleRaw: string): string {
  const cleanedParts: string[] = [];
  const declarations = styleRaw.split(';');
  for (const decl of declarations) {
    const idx = decl.indexOf(':');
    if (idx === -1) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (!ALLOWED_STYLE_PROPS.has(prop) || !val) continue;

    // Block dangerous CSS constructs
    const lowerVal = val.toLowerCase();
    if (
      lowerVal.includes('expression') ||
      lowerVal.includes('javascript:') ||
      lowerVal.includes('vbscript:') ||
      lowerVal.includes('url(') ||
      lowerVal.includes('@import') ||
      lowerVal.includes('behavior:') ||
      lowerVal.includes('-moz-binding')
    ) {
      continue;
    }

    if (prop === 'font-family') {
      const families = val
        .split(',')
        .map((f) => f.replace(/["']/g, '').trim())
        .filter((f) => ALLOWED_FONT_FAMILIES.has(f.toLowerCase()));
      if (families.length > 0) {
        cleanedParts.push(`font-family: ${families.join(', ')}`);
      }
      continue;
    }

    if (prop === 'color' || prop === 'background-color' || prop === 'background' || prop === 'border-color') {
      if (
        /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)|transparent|inherit|[a-z]{3,20})$/i.test(
          val
        )
      ) {
        cleanedParts.push(`${prop === 'background' ? 'background-color' : prop}: ${val}`);
      }
      continue;
    }

    if (prop === 'text-align') {
      if (/^(right|left|center|justify|start|end)$/i.test(val)) {
        cleanedParts.push(`text-align: ${val.toLowerCase()}`);
      }
      continue;
    }

    if (prop === 'font-weight') {
      if (/^(normal|bold|bolder|lighter|[1-9]00)$/i.test(val)) {
        cleanedParts.push(`font-weight: ${val.toLowerCase()}`);
      }
      continue;
    }

    if (prop === 'font-style') {
      if (/^(normal|italic|oblique)$/i.test(val)) {
        cleanedParts.push(`font-style: ${val.toLowerCase()}`);
      }
      continue;
    }

    if (prop === 'text-decoration') {
      if (/^(none|underline|line-through|underline line-through)$/i.test(val)) {
        cleanedParts.push(`text-decoration: ${val.toLowerCase()}`);
      }
      continue;
    }

    if (
      prop === 'font-size' ||
      prop === 'line-height' ||
      prop === 'margin' ||
      prop === 'margin-top' ||
      prop === 'margin-bottom' ||
      prop === 'padding' ||
      prop === 'border-radius' ||
      prop === 'width' ||
      prop === 'max-width'
    ) {
      if (/^(\d+(\.\d+)?(px|rem|em|%)?(\s+\d+(\.\d+)?(px|rem|em|%)?){0,3}|auto|normal)$/i.test(val)) {
        cleanedParts.push(`${prop}: ${val}`);
      }
      continue;
    }

    if (prop === 'border') {
      if (/^\d+px\s+(solid|dashed|dotted)\s+(#[0-9a-f]{3,8}|rgba?\([^)]+\)|[a-z]+)$/i.test(val)) {
        cleanedParts.push(`border: ${val}`);
      }
    }
  }
  return cleanedParts.join('; ');
}

function escapeAttr(val: string): string {
  return val
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Sanitizes Rich Text HTML on the server. Preserves safe formatting, paragraphs,
 * line breaks, colors, sizes, fonts, lists, tables, safe links, and safe images.
 */
export function sanitizeRichHtml(input: unknown): string {
  if (typeof input !== 'string') return '';
  let html = input.trim();
  if (!html) return '';

  // 1. Remove dangerous block tags together with their contents
  html = html.replace(/<\s*(script|style|iframe|object|embed|applet|svg|math|form|input|textarea|button|select|meta|link|base)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  // Remove self-closing / unclosed dangerous tags
  html = html.replace(/<\s*(script|style|iframe|object|embed|applet|svg|math|form|input|textarea|button|select|meta|link|base)\b[^>]*\/?>/gi, '');
  // Remove HTML comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  // 2. Filter every remaining tag and its attributes strictly
  html = html.replace(/<\s*(\/?)\s*([a-zA-Z0-9-]+)([^>]*)>/g, (_full, slash: string, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }
    if (slash === '/') {
      return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
    }

    // Parse attributes safely
    const attrMap: Record<string, string> = {};
    const attrRegex = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m: RegExpExecArray | null;
    while ((m = attrRegex.exec(rawAttrs)) !== null) {
      const name = m[1].toLowerCase();
      const value = m[2] ?? m[3] ?? m[4] ?? '';
      if (name.startsWith('on')) continue; // Strip all event handlers
      attrMap[name] = value;
    }

    const outAttrs: string[] = [];

    if (attrMap.dir && (attrMap.dir === 'rtl' || attrMap.dir === 'ltr' || attrMap.dir === 'auto')) {
      outAttrs.push(`dir="${attrMap.dir}"`);
    }

    let styleVal = attrMap.style ? sanitizeStyleAttribute(attrMap.style) : '';

    // Normalize legacy <font color="..." face="..." size="..."> emitted by contentEditable execCommand
    let finalTag = tag;
    if (tag === 'font') {
      finalTag = 'span';
      const extraStyles: string[] = [];
      if (attrMap.color && /^(#[0-9a-f]{3,8}|rgba?\([^)]+\)|[a-z]{3,20})$/i.test(attrMap.color.trim())) {
        extraStyles.push(`color: ${attrMap.color.trim()}`);
      }
      if (attrMap.face && ALLOWED_FONT_FAMILIES.has(attrMap.face.trim().toLowerCase())) {
        extraStyles.push(`font-family: ${attrMap.face.trim()}`);
      }
      if (extraStyles.length > 0) {
        styleVal = styleVal ? `${styleVal}; ${extraStyles.join('; ')}` : extraStyles.join('; ');
      }
    }

    if (styleVal) {
      outAttrs.push(`style="${escapeAttr(styleVal)}"`);
    }

    if (finalTag === 'a') {
      if (attrMap.href && isSafeUrl(attrMap.href, false)) {
        outAttrs.push(`href="${escapeAttr(attrMap.href.trim())}"`);
        if (attrMap.target === '_blank') {
          outAttrs.push('target="_blank"');
          outAttrs.push('rel="noopener noreferrer"');
        }
      }
    } else if (finalTag === 'img') {
      if (!attrMap.src || !isSafeUrl(attrMap.src, true)) {
        return '';
      }
      outAttrs.push(`src="${escapeAttr(attrMap.src.trim())}"`);
      outAttrs.push(`alt="${escapeAttr((attrMap.alt || '').slice(0, 200))}"`);
    } else if (finalTag === 'td' || finalTag === 'th') {
      if (attrMap.colspan && /^\d{1,2}$/.test(attrMap.colspan)) outAttrs.push(`colspan="${attrMap.colspan}"`);
      if (attrMap.rowspan && /^\d{1,2}$/.test(attrMap.rowspan)) outAttrs.push(`rowspan="${attrMap.rowspan}"`);
    }

    const attrStr = outAttrs.length > 0 ? ` ${outAttrs.join(' ')}` : '';
    return VOID_TAGS.has(finalTag) ? `<${finalTag}${attrStr} />` : `<${finalTag}${attrStr}>`;
  });

  // Replace any closing </font> with </span>
  html = html.replace(/<\/font>/gi, '</span>');

  return html;
}

/**
 * Extracts clean plain text from HTML for search indexing, meta descriptions, and previews.
 */
export function stripHtmlToPlainText(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h1|h2|h3|h4|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface RichTextAppearanceStyle {
  text_color: string;
  bg_color: string;
  font_family: string;
  font_size: number;
  line_height: number;
  paragraph_gap: number;
  text_align: 'right' | 'center' | 'left' | 'justify';
  display_mode: 'plain' | 'card' | 'bordered' | 'tinted';
}

export function sanitizeTextAppearanceStyle(raw: any, defaults?: Partial<RichTextAppearanceStyle>): RichTextAppearanceStyle {
  const base: RichTextAppearanceStyle = {
    text_color: defaults?.text_color ?? '',
    bg_color: defaults?.bg_color ?? '',
    font_family: defaults?.font_family ?? 'Vazirmatn',
    font_size: defaults?.font_size ?? 15,
    line_height: defaults?.line_height ?? 1.9,
    paragraph_gap: defaults?.paragraph_gap ?? 12,
    text_align: defaults?.text_align ?? 'right',
    display_mode: defaults?.display_mode ?? 'plain',
  };
  if (!raw || typeof raw !== 'object') return base;

  const isColor = (c: unknown) =>
    typeof c === 'string' &&
    (c.trim() === '' || /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(\s*,\s*(0|1|0?\.\d+))?\s*\)|transparent)$/i.test(c.trim()));

  const font = typeof raw.font_family === 'string' && ALLOWED_FONT_FAMILIES.has(raw.font_family.trim().toLowerCase())
    ? raw.font_family.trim()
    : base.font_family;

  const align = ['right', 'center', 'left', 'justify'].includes(raw.text_align) ? raw.text_align : base.text_align;
  const mode = ['plain', 'card', 'bordered', 'tinted'].includes(raw.display_mode) ? raw.display_mode : base.display_mode;

  return {
    text_color: isColor(raw.text_color) ? String(raw.text_color).trim() : base.text_color,
    bg_color: isColor(raw.bg_color) ? String(raw.bg_color).trim() : base.bg_color,
    font_family: font,
    font_size: Math.max(11, Math.min(36, Number(raw.font_size ?? base.font_size) || base.font_size)),
    line_height: Math.max(1.1, Math.min(3.2, Number(raw.line_height ?? base.line_height) || base.line_height)),
    paragraph_gap: Math.max(0, Math.min(48, Number(raw.paragraph_gap ?? base.paragraph_gap) || base.paragraph_gap)),
    text_align: align,
    display_mode: mode,
  };
}
