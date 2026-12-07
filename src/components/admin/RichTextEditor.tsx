import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Eraser,
  Eye,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link2,
  List,
  ListOrdered,
  Monitor,
  Palette,
  Redo2,
  SlidersHorizontal,
  Smartphone,
  Strikethrough,
  Table as TableIcon,
  Underline,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { RichTextStyle } from '../../types/tikama';
import { RichContentRenderer } from '../RichContentRenderer';

interface RichTextEditorProps {
  label: string;
  helperText?: string;
  value: string;
  onChange: (html: string) => void;
  styleConfig?: RichTextStyle;
  onStyleChange?: (style: RichTextStyle) => void;
  showStyleControls?: boolean;
  enableTables?: boolean;
  placeholder?: string;
  minHeight?: number;
  token?: string;
}

const FONT_FAMILIES = [
  { label: 'وزیرمتن (پیش‌فرض سایت)', value: 'Vazirmatn, sans-serif' },
  { label: 'تاهوما', value: 'Tahoma, sans-serif' },
  { label: 'ساده (Sans-Serif)', value: 'sans-serif' },
  { label: 'کلاسیک (Serif)', value: 'serif' },
];

const FONT_SIZES = [12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 32];

const TEXT_COLORS = [
  '#0f172a',
  '#334155',
  '#475569',
  '#e11d48',
  '#dc2626',
  '#d97706',
  '#059669',
  '#0284c7',
  '#4f46e5',
  '#7c3aed',
  '#ffffff',
];

const HIGHLIGHT_COLORS = [
  'transparent',
  '#fef3c7',
  '#ffe4e6',
  '#dcfce7',
  '#dbeafe',
  '#f3e8ff',
  '#f1f5f9',
];

const SAFE_EDITOR_TAGS = new Set([
  'p', 'div', 'br', 'span', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'hr',
  'a', 'img', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'sub', 'sup',
]);

function syncDomSafely(container: HTMLElement, html: string) {
  while (container.firstChild) {
    container.removeChild(container.firstChild);
  }
  const trimmed = (html || '').trim();
  if (!trimmed) return;

  const doc = new DOMParser().parseFromString(trimmed, 'text/html');
  const cloneSafe = (node: ChildNode): Node | null => {
    if (node.nodeType === Node.TEXT_NODE) {
      return document.createTextNode(node.textContent || '');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return null;
    const srcEl = node as HTMLElement;
    const tag = srcEl.tagName.toLowerCase();
    if (['script', 'style', 'iframe', 'object', 'embed', 'svg'].includes(tag)) return null;
    if (!SAFE_EDITOR_TAGS.has(tag)) {
      const frag = document.createDocumentFragment();
      srcEl.childNodes.forEach((c) => {
        const cloned = cloneSafe(c);
        if (cloned) frag.appendChild(cloned);
      });
      return frag;
    }
    const el = document.createElement(tag);
    const style = srcEl.getAttribute('style');
    if (style && !/expression|javascript:|vbscript:|url\s*\(/i.test(style)) {
      el.setAttribute('style', style);
    }
    const dir = srcEl.getAttribute('dir');
    if (dir === 'rtl' || dir === 'ltr') el.setAttribute('dir', dir);
    if (tag === 'a') {
      const href = srcEl.getAttribute('href') || '';
      if (/^(https?:|mailto:|tel:|\/)/i.test(href.trim())) {
        el.setAttribute('href', href.trim());
      }
    }
    if (tag === 'img') {
      const src = srcEl.getAttribute('src') || '';
      if (/^(https?:|\/|data:image\/(png|jpeg|jpg|webp|gif);base64,)/i.test(src.trim())) {
        el.setAttribute('src', src.trim());
        el.setAttribute('alt', srcEl.getAttribute('alt') || '');
      }
    }
    if (tag === 'td' || tag === 'th') {
      const colspan = srcEl.getAttribute('colspan');
      const rowspan = srcEl.getAttribute('rowspan');
      if (colspan && /^\d+$/.test(colspan)) el.setAttribute('colspan', colspan);
      if (rowspan && /^\d+$/.test(rowspan)) el.setAttribute('rowspan', rowspan);
    }
    srcEl.childNodes.forEach((c) => {
      const cloned = cloneSafe(c);
      if (cloned) el.appendChild(cloned);
    });
    return el;
  };

  doc.body.childNodes.forEach((child) => {
    const safeNode = cloneSafe(child);
    if (safeNode) container.appendChild(safeNode);
  });
}

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  label,
  helperText,
  value,
  onChange,
  styleConfig,
  onStyleChange,
  showStyleControls = false,
  enableTables = false,
  placeholder = 'متن خود را اینجا بنویسید... برای رفتن به خط جدید Enter بزنید.',
  minHeight = 200,
  token,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedRef = useRef<string>(value || '');
  const savedRangeRef = useRef<Range | null>(null);

  const [history, setHistory] = useState<string[]>([value || '']);
  const [historyIndex, setHistoryIndex] = useState(0);
  const [viewMode, setViewMode] = useState<'edit' | 'preview_desktop' | 'preview_mobile'>('edit');
  const [stylePanelOpen, setStylePanelOpen] = useState(false);

  // Popovers (no window.prompt!)
  const [activePopover, setActivePopover] = useState<'none' | 'textColor' | 'highlight' | 'link' | 'image' | 'table'>('none');
  const [linkUrl, setLinkUrl] = useState('https://');
  const [linkText, setLinkText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageUploading, setImageUploading] = useState(false);
  const [imageError, setImageError] = useState('');
  const [tableRows, setTableRows] = useState(3);
  const [tableCols, setTableCols] = useState(3);
  const [tableHasHeader, setTableHasHeader] = useState(true);

  const currentStyle: RichTextStyle = {
    text_color: styleConfig?.text_color || '#1e293b',
    bg_color: styleConfig?.bg_color || 'transparent',
    font_size: styleConfig?.font_size || 15,
    font_family: styleConfig?.font_family || 'Vazirmatn, sans-serif',
    line_height: styleConfig?.line_height || 1.9,
    paragraph_gap: styleConfig?.paragraph_gap ?? 10,
    text_align: styleConfig?.text_align || 'right',
    display_mode: styleConfig?.display_mode || 'plain',
  };

  // Sync external value changes (e.g. switching page, loading event, reverting version)
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if ((value || '') !== lastEmittedRef.current) {
      syncDomSafely(el, value || '');
      lastEmittedRef.current = value || '';
      setHistory([value || '']);
      setHistoryIndex(0);
    }
  }, [value]);

  // Initial mount populate
  useEffect(() => {
    const el = editorRef.current;
    if (el && viewMode === 'edit') {
      syncDomSafely(el, value || '');
      lastEmittedRef.current = value || '';
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewMode]);

  const saveSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const restoreSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
  };

  const pushSnapshot = (html: string) => {
    lastEmittedRef.current = html;
    onChange(html);
    setHistory((prev) => {
      const sliced = prev.slice(0, historyIndex + 1);
      if (sliced[sliced.length - 1] === html) return sliced;
      const next = [...sliced, html].slice(-50);
      setHistoryIndex(next.length - 1);
      return next;
    });
  };

  const emitFromDom = () => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML;
    pushSnapshot(html);
  };

  const execCmd = (command: string, val?: string) => {
    restoreSelection();
    try {
      document.execCommand('styleWithCSS', false, 'true');
    } catch {
      // ignore unsupported
    }
    document.execCommand(command, false, val);
    emitFromDom();
  };

  const applyFontSizePx = (px: number) => {
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      const range = sel.getRangeAt(0);
      const span = document.createElement('span');
      span.style.fontSize = `${px}px`;
      try {
        span.appendChild(range.extractContents());
        range.insertNode(span);
        sel.removeAllRanges();
        const newRange = document.createRange();
        newRange.selectNodeContents(span);
        sel.addRange(newRange);
      } catch {
        document.execCommand('fontSize', false, '4');
      }
      emitFromDom();
    } else if (onStyleChange) {
      onStyleChange({ ...currentStyle, font_size: px });
    }
  };

  const applyDirection = (dir: 'rtl' | 'ltr') => {
    restoreSelection();
    const sel = window.getSelection();
    if (sel && sel.anchorNode && editorRef.current) {
      let node: Node | null = sel.anchorNode;
      while (node && node !== editorRef.current && node.nodeType !== Node.ELEMENT_NODE) {
        node = node.parentNode;
      }
      while (
        node &&
        node !== editorRef.current &&
        !['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'LI', 'BLOCKQUOTE'].includes((node as HTMLElement).tagName)
      ) {
        node = node.parentNode;
      }
      if (node && node !== editorRef.current) {
        (node as HTMLElement).setAttribute('dir', dir);
        (node as HTMLElement).style.textAlign = dir === 'rtl' ? 'right' : 'left';
        emitFromDom();
        return;
      }
    }
    execCmd(dir === 'rtl' ? 'justifyRight' : 'justifyLeft');
  };

  const handleUndo = () => {
    if (historyIndex <= 0) return;
    const nextIdx = historyIndex - 1;
    const prevHtml = history[nextIdx] || '';
    setHistoryIndex(nextIdx);
    lastEmittedRef.current = prevHtml;
    if (editorRef.current) syncDomSafely(editorRef.current, prevHtml);
    onChange(prevHtml);
  };

  const handleRedo = () => {
    if (historyIndex >= history.length - 1) return;
    const nextIdx = historyIndex + 1;
    const nextHtml = history[nextIdx] || '';
    setHistoryIndex(nextIdx);
    lastEmittedRef.current = nextHtml;
    if (editorRef.current) syncDomSafely(editorRef.current, nextHtml);
    onChange(nextHtml);
  };

  const insertLink = () => {
    const cleanUrl = linkUrl.trim();
    if (!cleanUrl || !/^(https?:|mailto:|tel:|\/)/i.test(cleanUrl)) return;
    restoreSelection();
    const sel = window.getSelection();
    const a = document.createElement('a');
    a.href = cleanUrl;
    if (cleanUrl.startsWith('http')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed && !linkText.trim()) {
      const range = sel.getRangeAt(0);
      a.appendChild(range.extractContents());
      range.insertNode(a);
    } else {
      a.textContent = linkText.trim() || cleanUrl;
      if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
        const range = sel.getRangeAt(0);
        range.deleteContents();
        range.insertNode(a);
      } else {
        editorRef.current?.appendChild(a);
      }
    }
    setActivePopover('none');
    setLinkUrl('https://');
    setLinkText('');
    emitFromDom();
  };

  const insertImageNode = (src: string, alt: string) => {
    const clean = src.trim();
    if (!clean || !/^(https?:|\/|data:image\/)/i.test(clean)) return;
    restoreSelection();
    const p = document.createElement('p');
    const img = document.createElement('img');
    img.src = clean;
    img.alt = alt.trim() || 'تصویر';
    img.style.maxWidth = '100%';
    img.style.borderRadius = '12px';
    p.appendChild(img);

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.collapse(false);
      range.insertNode(p);
    } else {
      editorRef.current?.appendChild(p);
    }
    setActivePopover('none');
    setImageUrl('');
    setImageAlt('');
    setImageError('');
    emitFromDom();
  };

  const handleImageFileUpload = async (file: File | null) => {
    if (!file) return;
    setImageError('');
    if (file.size > 6 * 1024 * 1024) {
      setImageError('حداکثر حجم مجاز تصویر ۶ مگابایت است.');
      return;
    }
    setImageUploading(true);
    try {
      if (token) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('title', file.name);
        fd.append('folder', 'cms');
        const res = await fetch('/api/admin/media/upload', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
          },
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'خطا در آپلود تصویر');
        insertImageNode(data.url, imageAlt || file.name);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('خطا در خواندن فایل'));
          reader.readAsDataURL(file);
        });
        insertImageNode(dataUrl, imageAlt || file.name);
      }
    } catch (err) {
      setImageError(err instanceof Error ? err.message : 'خطا در آپلود تصویر');
    } finally {
      setImageUploading(false);
    }
  };

  const insertTable = () => {
    const rCount = Math.min(12, Math.max(1, tableRows));
    const cCount = Math.min(8, Math.max(1, tableCols));
    restoreSelection();
    const table = document.createElement('table');
    table.style.width = '100%';
    table.style.borderCollapse = 'collapse';
    if (tableHasHeader) {
      const thead = document.createElement('thead');
      const tr = document.createElement('tr');
      for (let c = 0; c < cCount; c++) {
        const th = document.createElement('th');
        th.textContent = `ستون ${c + 1}`;
        tr.appendChild(th);
      }
      thead.appendChild(tr);
      table.appendChild(thead);
    }
    const tbody = document.createElement('tbody');
    const bodyRows = tableHasHeader ? Math.max(1, rCount - 1) : rCount;
    for (let r = 0; r < bodyRows; r++) {
      const tr = document.createElement('tr');
      for (let c = 0; c < cCount; c++) {
        const td = document.createElement('td');
        td.textContent = 'متن';
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);

    const afterP = document.createElement('p');
    afterP.appendChild(document.createElement('br'));

    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      const range = sel.getRangeAt(0);
      range.collapse(false);
      range.insertNode(afterP);
      range.insertNode(table);
    } else {
      editorRef.current?.appendChild(table);
      editorRef.current?.appendChild(afterP);
    }
    setActivePopover('none');
    emitFromDom();
  };

  const clearFormatting = () => {
    execCmd('removeFormat');
    execCmd('formatBlock', 'p');
  };

  const updateStyle = (patch: Partial<RichTextStyle>) => {
    if (!onStyleChange) return;
    onStyleChange({ ...currentStyle, ...patch });
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50 border-b border-slate-200">
        <div>
          <label className="text-sm font-extrabold text-slate-900 block">{label}</label>
          {helperText && <p className="text-[11px] text-slate-500 mt-0.5">{helperText}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {showStyleControls && onStyleChange && (
            <button
              type="button"
              onClick={() => setStylePanelOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition ${
                stylePanelOpen
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              تنظیمات ظاهری
            </button>
          )}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setViewMode('edit')}
              className={`px-2.5 py-1 rounded-md transition ${
                viewMode === 'edit' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              ویرایشگر
            </button>
            <button
              type="button"
              onClick={() => setViewMode('preview_desktop')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                viewMode === 'preview_desktop' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
              دسکتاپ
            </button>
            <button
              type="button"
              onClick={() => setViewMode('preview_mobile')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md transition ${
                viewMode === 'preview_mobile' ? 'bg-rose-600 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              موبایل
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Appearance Settings Panel */}
      {showStyleControls && onStyleChange && stylePanelOpen && (
        <div className="p-4 bg-slate-50/80 border-b border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <span className="block font-bold text-slate-700 mb-1">حالت کادر نمایش</span>
            <select
              value={currentStyle.display_mode || 'plain'}
              onChange={(e) => updateStyle({ display_mode: e.target.value as RichTextStyle['display_mode'] })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="plain">ساده (بدون کادر)</option>
              <option value="card">کارت سفید با سایه</option>
              <option value="bordered">کادر خطی مشخص</option>
              <option value="tinted">کادر با پس‌زمینه ملایم</option>
            </select>
          </div>
          <div>
            <span className="block font-bold text-slate-700 mb-1">رنگ متن پیش‌فرض</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={currentStyle.text_color || '#1e293b'}
                onChange={(e) => updateStyle({ text_color: e.target.value })}
                className="h-8 w-10 rounded cursor-pointer border border-slate-200"
              />
              <span className="font-mono text-[11px] text-slate-600">{currentStyle.text_color || '#1e293b'}</span>
            </div>
          </div>
          <div>
            <span className="block font-bold text-slate-700 mb-1">رنگ پس‌زمینه بخش</span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={currentStyle.bg_color && currentStyle.bg_color !== 'transparent' ? currentStyle.bg_color : '#ffffff'}
                onChange={(e) => updateStyle({ bg_color: e.target.value })}
                className="h-8 w-10 rounded cursor-pointer border border-slate-200"
              />
              <button
                type="button"
                onClick={() => updateStyle({ bg_color: 'transparent' })}
                className="px-2 py-1 rounded border border-slate-200 bg-white text-[11px] hover:bg-slate-100"
              >
                شفاف
              </button>
            </div>
          </div>
          <div>
            <span className="block font-bold text-slate-700 mb-1">تراز متن پیش‌فرض</span>
            <select
              value={currentStyle.text_align || 'right'}
              onChange={(e) => updateStyle({ text_align: e.target.value as RichTextStyle['text_align'] })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              <option value="right">راست‌چین</option>
              <option value="center">وسط‌چین</option>
              <option value="left">چپ‌چین</option>
              <option value="justify">هم‌تراز (Justify)</option>
            </select>
          </div>
          <div>
            <span className="block font-bold text-slate-700 mb-1">فونت پایه بخش</span>
            <select
              value={currentStyle.font_family || 'Vazirmatn, sans-serif'}
              onChange={(e) => updateStyle({ font_family: e.target.value })}
              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium"
            >
              {FONT_FAMILIES.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span className="block font-bold text-slate-700 mb-1">اندازه فونت ({currentStyle.font_size}px)</span>
            <input
              type="range"
              min={12}
              max={24}
              value={currentStyle.font_size || 15}
              onChange={(e) => updateStyle({ font_size: Number(e.target.value) })}
              className="w-full accent-rose-600"
            />
          </div>
          <div>
            <span className="block font-bold text-slate-700 mb-1">فاصله خطوط ({currentStyle.line_height})</span>
            <input
              type="range"
              min={1.4}
              max={2.4}
              step={0.1}
              value={currentStyle.line_height || 1.9}
              onChange={(e) => updateStyle({ line_height: Number(e.target.value) })}
              className="w-full accent-rose-600"
            />
          </div>
          <div>
            <span className="block font-bold text-slate-700 mb-1">فاصله پاراگراف‌ها ({currentStyle.paragraph_gap}px)</span>
            <input
              type="range"
              min={4}
              max={28}
              step={2}
              value={currentStyle.paragraph_gap ?? 10}
              onChange={(e) => updateStyle({ paragraph_gap: Number(e.target.value) })}
              className="w-full accent-rose-600"
            />
          </div>
        </div>
      )}

      {/* Editor Toolbar */}
      {viewMode === 'edit' && (
        <div className="relative border-b border-slate-200 bg-white px-2.5 py-2 flex flex-wrap items-center gap-1">
          {/* Undo / Redo */}
          <button
            type="button"
            onClick={handleUndo}
            disabled={historyIndex <= 0}
            title="بازگشت (Undo)"
            className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100 disabled:opacity-35"
          >
            <Undo2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={historyIndex >= history.length - 1}
            title="جلو (Redo)"
            className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100 disabled:opacity-35"
          >
            <Redo2 className="w-4 h-4" />
          </button>

          <span className="w-px h-5 bg-slate-200 mx-1" />

          {/* Heading / Block Selector */}
          <select
            aria-label="ساختار متن"
            defaultValue="p"
            onChange={(e) => {
              execCmd('formatBlock', e.target.value);
              e.target.value = 'p';
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold text-slate-700"
          >
            <option value="p">پاراگراف معمولی</option>
            <option value="h2">تیتر اصلی (H2)</option>
            <option value="h3">زیرتیتر (H3)</option>
            <option value="h4">تیتر کوچک (H4)</option>
            <option value="blockquote">نقل‌قول / تاکید</option>
          </select>

          {/* Font Family */}
          <select
            aria-label="فونت متن"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                execCmd('fontName', e.target.value);
                e.target.value = '';
              }
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700 max-w-[130px]"
          >
            <option value="">فونت...</option>
            {FONT_FAMILIES.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </select>

          {/* Font Size */}
          <select
            aria-label="اندازه فونت"
            defaultValue=""
            onChange={(e) => {
              if (e.target.value) {
                applyFontSizePx(Number(e.target.value));
                e.target.value = '';
              }
            }}
            className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-700"
          >
            <option value="">سایز...</option>
            {FONT_SIZES.map((sz) => (
              <option key={sz} value={sz}>
                {sz}px
              </option>
            ))}
          </select>

          <span className="w-px h-5 bg-slate-200 mx-1" />

          {/* Text Formats */}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('bold')} title="ضخیم (Bold)" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <Bold className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('italic')} title="مورب (Italic)" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <Italic className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('underline')} title="زیرخط (Underline)" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <Underline className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('strikeThrough')} title="خط‌خورده" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <Strikethrough className="w-4 h-4" />
          </button>

          {/* Text Color & Highlight */}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setActivePopover((p) => (p === 'textColor' ? 'none' : 'textColor'))}
            title="رنگ متن"
            className={`p-1.5 rounded-lg hover:bg-slate-100 ${activePopover === 'textColor' ? 'bg-rose-50 text-rose-600' : 'text-slate-700'}`}
          >
            <Palette className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setActivePopover((p) => (p === 'highlight' ? 'none' : 'highlight'))}
            title="هایلایت / پس‌زمینه متن"
            className={`p-1.5 rounded-lg hover:bg-slate-100 ${activePopover === 'highlight' ? 'bg-amber-50 text-amber-600' : 'text-slate-700'}`}
          >
            <Highlighter className="w-4 h-4" />
          </button>

          <span className="w-px h-5 bg-slate-200 mx-1" />

          {/* Alignment & Direction */}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyRight')} title="راست‌چین" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <AlignRight className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyCenter')} title="وسط‌چین" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <AlignCenter className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyLeft')} title="چپ‌چین" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <AlignLeft className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('justifyFull')} title="هم‌تراز" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <AlignJustify className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => applyDirection('rtl')} title="جهت راست‌به‌چپ" className="px-1.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100">
            RTL
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => applyDirection('ltr')} title="جهت چپ‌به‌راست" className="px-1.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100">
            LTR
          </button>

          <span className="w-px h-5 bg-slate-200 mx-1" />

          {/* Lists */}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('insertUnorderedList')} title="لیست نقطه‌ای" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <List className="w-4 h-4" />
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => execCmd('insertOrderedList')} title="لیست شماره‌دار" className="p-1.5 rounded-lg text-slate-700 hover:bg-slate-100">
            <ListOrdered className="w-4 h-4" />
          </button>

          <span className="w-px h-5 bg-slate-200 mx-1" />

          {/* Link / Image / Table */}
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setActivePopover((p) => (p === 'link' ? 'none' : 'link'))}
            title="افزودن لینک"
            className={`p-1.5 rounded-lg hover:bg-slate-100 ${activePopover === 'link' ? 'bg-rose-50 text-rose-600' : 'text-slate-700'}`}
          >
            <Link2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              saveSelection();
            }}
            onClick={() => setActivePopover((p) => (p === 'image' ? 'none' : 'image'))}
            title="افزودن تصویر"
            className={`p-1.5 rounded-lg hover:bg-slate-100 ${activePopover === 'image' ? 'bg-rose-50 text-rose-600' : 'text-slate-700'}`}
          >
            <ImageIcon className="w-4 h-4" />
          </button>
          {enableTables && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveSelection();
              }}
              onClick={() => setActivePopover((p) => (p === 'table' ? 'none' : 'table'))}
              title="افزودن جدول"
              className={`p-1.5 rounded-lg hover:bg-slate-100 ${activePopover === 'table' ? 'bg-rose-50 text-rose-600' : 'text-slate-700'}`}
            >
              <TableIcon className="w-4 h-4" />
            </button>
          )}

          {/* Clear Formatting */}
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={clearFormatting} title="پاک کردن قالب‌بندی متن انتخاب‌شده" className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 mr-auto">
            <Eraser className="w-4 h-4" />
          </button>

          {/* Inline Popovers */}
          {activePopover === 'textColor' && (
            <div className="w-full mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">رنگ متن انتخاب‌شده:</span>
              {TEXT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    execCmd('foreColor', c);
                    setActivePopover('none');
                  }}
                  style={{ backgroundColor: c }}
                  className="w-6 h-6 rounded-full border border-slate-300 shadow-xs hover:scale-110 transition"
                />
              ))}
              <input
                type="color"
                onChange={(e) => execCmd('foreColor', e.target.value)}
                className="w-7 h-7 rounded cursor-pointer border border-slate-300"
              />
              <button type="button" onClick={() => setActivePopover('none')} className="mr-auto text-slate-500 hover:text-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activePopover === 'highlight' && (
            <div className="w-full mt-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-700">هایلایت متن:</span>
              {HIGHLIGHT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    execCmd('hiliteColor', c);
                    setActivePopover('none');
                  }}
                  style={{ backgroundColor: c === 'transparent' ? '#ffffff' : c }}
                  className="px-2 h-6 rounded-lg border border-slate-300 text-[11px] font-bold hover:scale-105 transition"
                >
                  {c === 'transparent' ? 'بدون رنگ' : ''}
                </button>
              ))}
              <button type="button" onClick={() => setActivePopover('none')} className="mr-auto text-slate-500 hover:text-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activePopover === 'link' && (
            <div className="w-full mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-2">
              <input
                type="url"
                dir="ltr"
                value={linkUrl}
                onChange={(e) => setLinkUrl(e.target.value)}
                placeholder="https://example.com"
                className="flex-1 min-w-[180px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                placeholder="عنوان لینک (اختیاری)"
                className="flex-1 min-w-[140px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
              />
              <button type="button" onClick={insertLink} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700">
                درج لینک
              </button>
              <button type="button" onClick={() => setActivePopover('none')} className="p-1.5 text-slate-500 hover:text-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {activePopover === 'image' && (
            <div className="w-full mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold cursor-pointer hover:bg-slate-800">
                  <Upload className="w-3.5 h-3.5" />
                  {imageUploading ? 'در حال آپلود...' : 'آپلود تصویر از سیستم'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    className="hidden"
                    disabled={imageUploading}
                    onChange={(e) => handleImageFileUpload(e.target.files?.[0] || null)}
                  />
                </label>
                <span className="text-[11px] text-slate-500">یا آدرس تصویر را وارد کنید:</span>
                <button type="button" onClick={() => setActivePopover('none')} className="mr-auto text-slate-500 hover:text-slate-800">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="url"
                  dir="ltr"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://... یا /uploads/..."
                  className="flex-1 min-w-[180px] rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={imageAlt}
                  onChange={(e) => setImageAlt(e.target.value)}
                  placeholder="توضیح جایگزین تصویر (Alt)"
                  className="w-44 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => insertImageNode(imageUrl, imageAlt)}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-700"
                >
                  درج تصویر
                </button>
              </div>
              {imageError && <p className="text-xs font-bold text-rose-600">{imageError}</p>}
            </div>
          )}

          {activePopover === 'table' && enableTables && (
            <div className="w-full mt-2 p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center gap-3 text-xs">
              <label className="flex items-center gap-1.5 font-bold text-slate-700">
                تعداد ردیف:
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={tableRows}
                  onChange={(e) => setTableRows(Number(e.target.value))}
                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-1.5 font-bold text-slate-700">
                تعداد ستون:
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={tableCols}
                  onChange={(e) => setTableCols(Number(e.target.value))}
                  className="w-16 rounded-lg border border-slate-200 bg-white px-2 py-1"
                />
              </label>
              <label className="flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={tableHasHeader}
                  onChange={(e) => setTableHasHeader(e.target.checked)}
                  className="accent-rose-600"
                />
                ردیف سرستون
              </label>
              <button type="button" onClick={insertTable} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-bold hover:bg-rose-700">
                ایجاد جدول
              </button>
              <button type="button" onClick={() => setActivePopover('none')} className="mr-auto text-slate-500 hover:text-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Editable Area OR Live Preview */}
      {viewMode === 'edit' ? (
        <div className="relative">
          {!value.replace(/<[^>]+>/g, '').trim() && !value.includes('<img') && !value.includes('<table') && (
            <div className="pointer-events-none absolute top-4 right-4 left-4 text-sm text-slate-400 select-none">
              {placeholder}
            </div>
          )}
          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            dir="rtl"
            onInput={emitFromDom}
            onKeyUp={saveSelection}
            onMouseUp={saveSelection}
            onBlur={() => {
              saveSelection();
              emitFromDom();
            }}
            style={{
              minHeight: `${minHeight}px`,
              color: currentStyle.text_color,
              backgroundColor:
                currentStyle.bg_color && currentStyle.bg_color !== 'transparent' ? currentStyle.bg_color : '#ffffff',
              fontSize: `${currentStyle.font_size}px`,
              fontFamily: currentStyle.font_family,
              lineHeight: currentStyle.line_height,
              textAlign: currentStyle.text_align,
            }}
            className="p-4 outline-none focus:ring-2 focus:ring-inset focus:ring-rose-500/20 [&_ul]:list-disc [&_ul]:pr-6 [&_ol]:list-decimal [&_ol]:pr-6 [&_h2]:text-xl [&_h2]:font-extrabold [&_h2]:my-2 [&_h3]:text-lg [&_h3]:font-bold [&_h3]:my-1.5 [&_blockquote]:border-r-4 [&_blockquote]:border-rose-500 [&_blockquote]:pr-3 [&_blockquote]:my-2 [&_table]:w-full [&_table]:border-collapse [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:p-2 [&_td]:border [&_td]:border-slate-300 [&_td]:p-2 [&_a]:text-rose-600 [&_a]:underline"
          />
        </div>
      ) : (
        <div className="p-5 bg-slate-100/80">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 mb-3">
            <Eye className="w-3.5 h-3.5 text-rose-600" />
            پیش‌نمایش دقیق نمایش در سایت ({viewMode === 'preview_mobile' ? 'نمای موبایل' : 'نمای دسکتاپ'})
          </div>
          <div
            className={`mx-auto bg-white rounded-2xl border border-slate-200 p-5 shadow-xs ${
              viewMode === 'preview_mobile' ? 'max-w-[390px]' : 'w-full'
            }`}
          >
            {value.trim() ? (
              <RichContentRenderer html={value} styleConfig={currentStyle} />
            ) : (
              <p className="text-sm text-slate-400">هنوز محتوایی وارد نشده است.</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
