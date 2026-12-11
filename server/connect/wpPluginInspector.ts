import zlib from 'zlib';

export interface WpZipInspectionReport {
  ok: boolean;
  fileCount: number;
  detectedKind: 'payment_gateway' | 'sms_panel' | 'mixed' | 'unknown';
  detectedProvider: string;
  pluginName: string;
  endpointsFound: string[];
  hooksFound: string[];
  warnings: string[];
  filesSample: string[];
}

/**
 * Pure-Node safe static ZIP analyzer for optional WordPress Bridge inspection.
 * NEVER extracts to disk, NEVER allows path traversal, and NEVER executes PHP files.
 */
export function inspectUploadedZipStatic(buffer: Buffer): WpZipInspectionReport {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error('فایل ZIP نامعتبر یا خالی است.');
  }
  if (buffer.length > 10 * 1024 * 1024) {
    throw new Error('حجم فایل ZIP نباید بیشتر از ۱۰ مگابایت باشد.');
  }

  // Locate End of Central Directory (0x06054b50)
  let eocdOffset = -1;
  const searchStart = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= searchStart; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('ساختار استاندارد آرشیو ZIP یافت نشد.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (totalEntries > 400) {
    throw new Error('تعداد فایل‌های داخل ZIP بیش از حد مجاز است (حداکثر ۴۰۰ فایل).');
  }

  const files: string[] = [];
  const endpoints = new Set<string>();
  const hooks = new Set<string>();
  const warnings = new Set<string>();
  const providerScores: Record<string, number> = {};
  let pluginName = '';
  let paymentSignal = 0;
  let smsSignal = 0;

  let cursor = cdOffset;
  for (let idx = 0; idx < totalEntries && cursor + 46 <= buffer.length; idx += 1) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compSize = buffer.readUInt32LE(cursor + 20);
    const uncompSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const fileName = buffer.slice(cursor + 46, cursor + 46 + nameLen).toString('utf8');
    cursor += 46 + nameLen + extraLen + commentLen;

    if (fileName.includes('..') || fileName.startsWith('/') || fileName.includes('\\..')) {
      warnings.add(`مسیر مشکوک Zip-Slip در فایل نادیده گرفته شد: ${fileName}`);
      continue;
    }
    if (!fileName.endsWith('/')) {
      files.push(fileName);
    }

    const lower = fileName.toLowerCase();
    if (!lower.endsWith('.php') && !lower.endsWith('.txt') && !lower.endsWith('.json')) continue;
    if (uncompSize > 512 * 1024 || compSize > 512 * 1024) continue;
    if (localHeaderOffset + 30 > buffer.length || buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) continue;

    const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    if (dataStart + compSize > buffer.length) continue;

    let text = '';
    try {
      const slice = buffer.slice(dataStart, dataStart + compSize);
      if (compressionMethod === 0) text = slice.toString('utf8');
      else if (compressionMethod === 8) text = zlib.inflateRawSync(slice).toString('utf8');
    } catch {
      continue;
    }
    if (!text) continue;

    if (!pluginName) {
      const m = text.match(/Plugin Name:\s*(.+)/i);
      if (m?.[1]) pluginName = m[1].trim().slice(0, 120);
    }

    const urlMatches = text.match(/https?:\/\/[a-zA-Z0-9._-]+(?::\d+)?\/[^\s'"`<>)]+/g) || [];
    for (const u of urlMatches.slice(0, 30)) {
      if (!/wordpress\.org|w3\.org|example\.com/i.test(u)) endpoints.add(u.slice(0, 140));
    }

    const hookMatches = text.match(/(woocommerce_[a-zA-Z0-9_]+|wp_remote_post|wp_remote_get|WC_Payment_Gateway)/g) || [];
    for (const h of hookMatches) {
      hooks.add(h);
      if (h.includes('WC_Payment_Gateway') || h.includes('woocommerce_')) paymentSignal += 1;
    }

    for (const [prov, re] of [
      ['zarinpal', /zarinpal/i],
      ['payping', /payping/i],
      ['sep', /sep\.shaparak|verifyTxnRandomSessionkey|OnlinePG/i],
      ['paystar', /paystar\.ir/i],
      ['pino', /pinosite\.com|pino/i],
      ['kavenegar', /kavenegar/i],
      ['ippanel', /ippanel|farazsms/i],
      ['smsir', /sms\.ir/i],
      ['melipayamak', /melipayamak|payamak-panel/i],
      ['farapayamak', /farapayamak/i],
    ] as [string, RegExp][]) {
      const hits = text.match(new RegExp(re.source, 'gi'));
      if (hits) {
        providerScores[prov] = (providerScores[prov] || 0) + hits.length;
        if (['pino', 'kavenegar', 'ippanel', 'smsir', 'melipayamak', 'farapayamak'].includes(prov)) smsSignal += hits.length;
        else paymentSignal += hits.length;
      }
    }

    if (/\b(eval|shell_exec|passthru|proc_open|unserialize)\s*\(/i.test(text)) {
      warnings.add(`الگوی حساس امنیتی در فایل ${fileName} مشاهده شد (نیاز به بررسی قبل از نصب در وردپرس ایزوله).`);
    }
  }

  const topProvider = Object.entries(providerScores).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const detectedKind: WpZipInspectionReport['detectedKind'] =
    paymentSignal > 0 && smsSignal > 0 ? 'mixed' : paymentSignal > 0 ? 'payment_gateway' : smsSignal > 0 ? 'sms_panel' : 'unknown';

  return {
    ok: true,
    fileCount: files.length,
    detectedKind,
    detectedProvider: topProvider,
    pluginName: pluginName || 'افزونه بدون سربرگ Plugin Name',
    endpointsFound: Array.from(endpoints).slice(0, 20),
    hooksFound: Array.from(hooks).slice(0, 20),
    warnings: Array.from(warnings),
    filesSample: files.slice(0, 30),
  };
}
