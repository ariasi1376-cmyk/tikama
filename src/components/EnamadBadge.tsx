import React, { useEffect, useRef } from 'react';

interface EnamadBadgeProps {
  enamadConfig?: {
    enabled: boolean;
    code: string;
  };
}

const ALLOWED_TAGS = new Set(['a', 'img', 'iframe', 'script', 'span', 'div']);
const ALLOWED_ATTRS = new Set([
  'href',
  'src',
  'alt',
  'title',
  'target',
  'rel',
  'referrerpolicy',
  'id',
  'code',
  'width',
  'height',
  'frameborder',
  'scrolling',
  'loading',
  'style',
]);

function isAllowedEnamadUrl(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return host === 'enamad.ir' || host.endsWith('.enamad.ir');
  } catch {
    return false;
  }
}

function buildSafeEnamadNode(node: ChildNode): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    const txt = node.textContent || '';
    return txt.trim() ? document.createTextNode(txt) : null;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return null;

  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (!ALLOWED_TAGS.has(tag)) return null;

  if (tag === 'script') {
    const src = el.getAttribute('src') || '';
    if (!src || !isAllowedEnamadUrl(src)) return null;
    if ((el.textContent || '').trim().length > 0) return null;
    const scriptEl = document.createElement('script');
    scriptEl.src = src;
    scriptEl.async = true;
    const refPolicy = el.getAttribute('referrerpolicy');
    if (refPolicy) scriptEl.setAttribute('referrerpolicy', refPolicy);
    return scriptEl;
  }

  if (tag === 'iframe') {
    const src = el.getAttribute('src') || '';
    if (!src || !isAllowedEnamadUrl(src)) return null;
  }

  const cleanEl = document.createElement(tag);
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase();
    if (name.startsWith('on') || !ALLOWED_ATTRS.has(name)) continue;
    if (name === 'href' || name === 'src') {
      if (!isAllowedEnamadUrl(attr.value)) return null;
      cleanEl.setAttribute(attr.name, attr.value);
    } else if (name === 'style') {
      // Allow safe cursor/sizing styles only; block url()/expression()
      if (!/url\s*\(|expression\s*\(|javascript\s*:/i.test(attr.value)) {
        cleanEl.setAttribute('style', attr.value);
      }
    } else {
      cleanEl.setAttribute(attr.name, attr.value);
    }
  }

  if (tag === 'a') {
    cleanEl.setAttribute('target', '_blank');
    cleanEl.setAttribute('rel', 'noopener noreferrer');
  }
  if (tag === 'iframe') {
    cleanEl.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
  }

  for (const child of Array.from(el.childNodes)) {
    const built = buildSafeEnamadNode(child);
    if (built) cleanEl.appendChild(built);
  }
  return cleanEl;
}

export const EnamadBadge: React.FC<EnamadBadgeProps> = ({ enamadConfig }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  const isEnabled = Boolean(enamadConfig?.enabled && enamadConfig?.code?.trim());
  const rawCode = enamadConfig?.code?.trim() || '';

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.replaceChildren();
    if (!isEnabled || !rawCode) return;

    const parser = new DOMParser();
    const doc = parser.parseFromString(rawCode, 'text/html');
    const fragment = document.createDocumentFragment();
    for (const child of Array.from(doc.body.childNodes)) {
      const built = buildSafeEnamadNode(child);
      if (built) fragment.appendChild(built);
    }
    if (fragment.childNodes.length > 0) {
      container.appendChild(fragment);
    }
  }, [isEnabled, rawCode]);

  if (!isEnabled) {
    return null;
  }

  return (
    <div className="flex flex-col items-center justify-center p-2.5 rounded-2xl bg-white dark:bg-white/95 border border-slate-200 dark:border-white/15 shadow-sm shrink-0">
      <div
        ref={containerRef}
        className="flex items-center justify-center [&_img]:max-h-20 [&_img]:w-auto [&_img]:object-contain cursor-pointer"
      />
      <span className="text-[10px] text-slate-600 mt-1.5 font-semibold whitespace-nowrap">
        نماد اعتماد الکترونیکی
      </span>
    </div>
  );
};
