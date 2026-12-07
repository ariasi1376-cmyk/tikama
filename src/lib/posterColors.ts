// Poster-harmonized color palette utilities with guaranteed readable contrast on white/print surfaces

export interface ExtractedPosterPalette {
  primary_color: string;
  secondary_color: string;
  accent_color: string;
}

export function parseHexRgb(hex?: string): [number, number, number] | null {
  const clean = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map((c) => c.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export function relativeLuminance(rgb: [number, number, number]): number {
  return (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
}

/**
 * Ensures any accent/primary color maintains high legibility against crisp white ticket paper.
 */
export function ensureReadableTicketColor(hex?: string, fallback = '#5B21B6', maxLum = 0.52): string {
  const rgb = parseHexRgb(hex);
  if (!rgb) return fallback;
  const lum = relativeLuminance(rgb);
  if (lum <= maxLum) return rgbToHex(rgb[0], rgb[1], rgb[2]);
  const factor = maxLum / Math.max(lum, 0.01);
  return rgbToHex(rgb[0] * factor, rgb[1] * factor, rgb[2] * factor);
}

export function tintTicketHex(hex: string, mixWhite = 0.93): string {
  const rgb = parseHexRgb(hex) || [91, 33, 182];
  return rgbToHex(
    rgb[0] * (1 - mixWhite) + 255 * mixWhite,
    rgb[1] * (1 - mixWhite) + 255 * mixWhite,
    rgb[2] * (1 - mixWhite) + 255 * mixWhite
  );
}

/**
 * Client-side dominant color extractor from an event poster image.
 * Clamps luminance and boosts chromatic clarity so extracted colors look cohesive & print-ready.
 */
export async function extractPosterPalette(imageUrl: string): Promise<ExtractedPosterPalette | null> {
  if (!imageUrl || typeof window === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        const size = 48;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        // Quantize into 16-level buckets prioritizing saturated chromatic tones for primary, deep tones for secondary
        const buckets = new Map<string, { r: number; g: number; b: number; weight: number; sat: number; lum: number }>();

        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3];
          if (a < 180) continue;
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const max = Math.max(r, g, b);
          const min = Math.min(r, g, b);
          const sat = max === 0 ? 0 : (max - min) / max;
          const lum = relativeLuminance([r, g, b]);

          // Skip pure white/pure black extremes for dominant brand primary
          if (lum > 0.92 || lum < 0.06) continue;

          const key = `${Math.floor(r / 24)}-${Math.floor(g / 24)}-${Math.floor(b / 24)}`;
          const prev = buckets.get(key) || { r: 0, g: 0, b: 0, weight: 0, sat: 0, lum: 0 };
          const w = 1 + sat * 2.8;
          prev.r += r * w;
          prev.g += g * w;
          prev.b += b * w;
          prev.weight += w;
          prev.sat += sat * w;
          prev.lum += lum * w;
          buckets.set(key, prev);
        }

        const ranked = Array.from(buckets.values())
          .map((b) => ({
            r: b.r / b.weight,
            g: b.g / b.weight,
            b: b.b / b.weight,
            score: b.weight * (0.4 + (b.sat / b.weight) * 1.6),
            sat: b.sat / b.weight,
            lum: b.lum / b.weight,
          }))
          .sort((a, b) => b.score - a.score);

        if (ranked.length === 0) {
          resolve(null);
          return;
        }

        const best = ranked[0];
        const primaryRaw = rgbToHex(best.r, best.g, best.b);
        const primary = ensureReadableTicketColor(primaryRaw, '#5B21B6', 0.48);

        // Find a secondary deep tone or derive a darker harmonized slate from primary
        const darkCandidate = ranked.find((c) => c.lum < 0.34);
        const secondary = darkCandidate
          ? ensureReadableTicketColor(rgbToHex(darkCandidate.r, darkCandidate.g, darkCandidate.b), '#0F172A', 0.28)
          : ensureReadableTicketColor(rgbToHex(best.r * 0.32, best.g * 0.32, best.b * 0.38), '#0F172A', 0.24);

        // Find a contrasting accent tone
        const accentCandidate = ranked.find(
          (c) => Math.abs(c.r - best.r) + Math.abs(c.g - best.g) + Math.abs(c.b - best.b) > 130 && c.sat > 0.25
        );
        const accent = accentCandidate
          ? rgbToHex(accentCandidate.r, accentCandidate.g, accentCandidate.b)
          : rgbToHex(
              Math.min(255, best.r * 1.15 + 30),
              Math.min(255, best.g * 1.15 + 30),
              Math.min(255, best.b * 1.15 + 30)
            );

        resolve({
          primary_color: primary,
          secondary_color: secondary,
          accent_color: accent,
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => resolve(null);
    img.src = imageUrl;
  });
}

export function hasVisibleRichText(html?: string | null): boolean {
  if (!html) return false;
  const plain = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > 0;
}
