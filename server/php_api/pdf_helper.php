<?php
/**
 * TIKAMA | تیکاما — Pure PHP 8.2 Multi-Page Persian Ticket PDF & Scannable QR Generator
 * Uses GD + Vazirmatn TTF + Persian Glyph Shaping/BiDi + 1920x819 Official Template PNG
 * Zero Composer, Chrome, or Node.js dependency (compatible with cPanel PHP 8.2).
 */
declare(strict_types=1);

/**
 * Pure-PHP Byte-mode QR Code Matrix Builder (Versions 1..6, ECC Level M)
 * Supports all TKM8:..., TKM:... and ASCII QR strings up to 106 bytes cleanly.
 */
function tikama_qr_matrix(string $data): array
{
    $bytes = array_values(unpack('C*', $data) ?: []);
    $len = count($bytes);

    // Version specs for ECC-M: [version => [size, dataCodewords, ecPerBlock, numBlocks, alignPos]]
    $specs = [
        1 => [21, 16, 10, 1, []],
        2 => [25, 28, 16, 1, [6, 18]],
        3 => [29, 44, 26, 1, [6, 22]],
        4 => [33, 64, 18, 2, [6, 26]],
        5 => [37, 86, 24, 2, [6, 30]],
        6 => [41, 108, 16, 4, [6, 34]],
    ];

    $ver = 6;
    foreach ($specs as $v => $sp) {
        if ($len + 2 <= $sp[1]) {
            $ver = $v;
            break;
        }
    }
    [$size, $dataCap, $ecPerBlock, $numBlocks, $alignPos] = $specs[$ver];

    // Bit buffer: mode 0100 (Byte) + 8-bit length + data + terminator + padding
    $bits = [0, 1, 0, 0];
    for ($i = 7; $i >= 0; $i--) {
        $bits[] = ($len >> $i) & 1;
    }
    foreach ($bytes as $b) {
        for ($i = 7; $i >= 0; $i--) {
            $bits[] = ($b >> $i) & 1;
        }
    }
    $capBits = $dataCap * 8;
    for ($i = 0; $i < 4 && count($bits) < $capBits; $i++) {
        $bits[] = 0;
    }
    while (count($bits) % 8 !== 0) {
        $bits[] = 0;
    }
    $padBytes = [0xEC, 0x11];
    $pIdx = 0;
    while (count($bits) < $capBits) {
        $pb = $padBytes[$pIdx % 2];
        for ($i = 7; $i >= 0; $i--) {
            $bits[] = ($pb >> $i) & 1;
        }
        $pIdx++;
    }

    $codewords = [];
    for ($i = 0; $i < count($bits); $i += 8) {
        $val = 0;
        for ($j = 0; $j < 8; $j++) {
            $val = ($val << 1) | ($bits[$i + $j] ?? 0);
        }
        $codewords[] = $val;
    }

    // GF(256) with primitive 0x11D
    $gfExp = array_fill(0, 512, 0);
    $gfLog = array_fill(0, 256, 0);
    $x = 1;
    for ($i = 0; $i < 255; $i++) {
        $gfExp[$i] = $x;
        $gfLog[$x] = $i;
        $x <<= 1;
        if ($x & 0x100) {
            $x ^= 0x11D;
        }
    }
    for ($i = 255; $i < 512; $i++) {
        $gfExp[$i] = $gfExp[$i - 255];
    }
    $gfMul = static function (int $a, int $b) use ($gfExp, $gfLog): int {
        if ($a === 0 || $b === 0) {
            return 0;
        }
        return $gfExp[$gfLog[$a] + $gfLog[$b]];
    };

    // Reed-Solomon generator polynomial of degree $ecPerBlock
    $gen = [1];
    for ($i = 0; $i < $ecPerBlock; $i++) {
        $next = array_fill(0, count($gen) + 1, 0);
        $root = $gfExp[$i];
        for ($j = 0; $j < count($gen); $j++) {
            $next[$j] ^= $gen[$j];
            $next[$j + 1] ^= $gfMul($gen[$j], $root);
        }
        $gen = $next;
    }

    // Split into blocks & compute ECC
    $baseLen = intdiv($dataCap, $numBlocks);
    $extra = $dataCap % $numBlocks;
    $dataBlocks = [];
    $ecBlocks = [];
    $off = 0;
    for ($b = 0; $b < $numBlocks; $b++) {
        $bLen = $baseLen + ($b >= ($numBlocks - $extra) ? 1 : 0);
        $blk = array_slice($codewords, $off, $bLen);
        $off += $bLen;
        $dataBlocks[] = $blk;

        $rem = array_merge($blk, array_fill(0, $ecPerBlock, 0));
        for ($i = 0; $i < $bLen; $i++) {
            $coef = $rem[$i];
            if ($coef !== 0) {
                for ($j = 0; $j < count($gen); $j++) {
                    $rem[$i + $j] ^= $gfMul($gen[$j], $coef);
                }
            }
        }
        $ecBlocks[] = array_slice($rem, $bLen);
    }

    // Interleave data and EC codewords
    $finalBytes = [];
    $maxDataLen = $baseLen + ($extra > 0 ? 1 : 0);
    for ($i = 0; $i < $maxDataLen; $i++) {
        foreach ($dataBlocks as $blk) {
            if (isset($blk[$i])) {
                $finalBytes[] = $blk[$i];
            }
        }
    }
    for ($i = 0; $i < $ecPerBlock; $i++) {
        foreach ($ecBlocks as $blk) {
            if (isset($blk[$i])) {
                $finalBytes[] = $blk[$i];
            }
        }
    }

    // Build matrix (-1 unset, 0 light, 1 dark) and reserved mask
    $mat = array_fill(0, $size, array_fill(0, $size, 0));
    $res = array_fill(0, $size, array_fill(0, $size, false));

    $setModule = static function (int $r, int $c, int $v) use (&$mat, &$res, $size): void {
        if ($r >= 0 && $r < $size && $c >= 0 && $c < $size) {
            $mat[$r][$c] = $v;
            $res[$r][$c] = true;
        }
    };

    $drawFinder = static function (int $tr, int $tc) use ($setModule): void {
        for ($dr = -1; $dr <= 7; $dr++) {
            for ($dc = -1; $dc <= 7; $dc++) {
                $inFinder = $dr >= 0 && $dr <= 6 && $dc >= 0 && $dc <= 6;
                $dark = $inFinder && ($dr === 0 || $dr === 6 || $dc === 0 || $dc === 6 || ($dr >= 2 && $dr <= 4 && $dc >= 2 && $dc <= 4));
                $setModule($tr + $dr, $tc + $dc, $dark ? 1 : 0);
            }
        }
    };

    $drawFinder(0, 0);
    $drawFinder(0, $size - 7);
    $drawFinder($size - 7, 0);

    // Timing patterns
    for ($i = 8; $i < $size - 8; $i++) {
        $v = ($i % 2 === 0) ? 1 : 0;
        $setModule(6, $i, $v);
        $setModule($i, 6, $v);
    }

    // Alignment patterns
    if (!empty($alignPos)) {
        foreach ($alignPos as $ar) {
            foreach ($alignPos as $ac) {
                if (($ar === 6 && $ac === 6) || ($ar === 6 && $ac === $size - 7) || ($ar === $size - 7 && $ac === 6)) {
                    continue;
                }
                for ($dr = -2; $dr <= 2; $dr++) {
                    for ($dc = -2; $dc <= 2; $dc++) {
                        $dark = abs($dr) === 2 || abs($dc) === 2 || ($dr === 0 && $dc === 0);
                        $setModule($ar + $dr, $ac + $dc, $dark ? 1 : 0);
                    }
                }
            }
        }
    }

    // Dark module & reserve format areas
    $setModule(4 * $ver + 9, 8, 1);
    for ($i = 0; $i < 9; $i++) {
        if (!$res[8][$i]) {
            $res[8][$i] = true;
        }
        if (!$res[$i][8]) {
            $res[$i][8] = true;
        }
    }
    for ($i = 0; $i < 8; $i++) {
        $res[8][$size - 1 - $i] = true;
        $res[$size - 1 - $i][8] = true;
    }

    // Place data bits (zig-zag) with Mask 0 ((r + c) % 2 === 0)
    $bitStream = [];
    foreach ($finalBytes as $b) {
        for ($i = 7; $i >= 0; $i--) {
            $bitStream[] = ($b >> $i) & 1;
        }
    }
    $bIdx = 0;
    $up = true;
    for ($col = $size - 1; $col > 0; $col -= 2) {
        if ($col === 6) {
            $col--;
        }
        for ($step = 0; $step < $size; $step++) {
            $row = $up ? ($size - 1 - $step) : $step;
            for ($dx = 0; $dx < 2; $dx++) {
                $c = $col - $dx;
                if (!$res[$row][$c]) {
                    $bit = $bitStream[$bIdx++] ?? 0;
                    if ((($row + $c) % 2) === 0) {
                        $bit ^= 1;
                    }
                    $mat[$row][$c] = $bit;
                }
            }
        }
        $up = !$up;
    }

    // Format string for ECC M (00) + Mask 0 (000) -> 15-bit BCH + XOR 0x5412 = 0x5412?
    // Precomputed exact 15-bit format bits for ECC=M(00), Mask=0(000): 101010000010010 (MSB->LSB)
    $fmtBits = [1, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0];
    $c1 = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
    $c2 = [[$size - 1, 8], [$size - 2, 8], [$size - 3, 8], [$size - 4, 8], [$size - 5, 8], [$size - 6, 8], [$size - 7, 8], [8, $size - 8], [8, $size - 7], [8, $size - 6], [8, $size - 5], [8, $size - 4], [8, $size - 3], [8, $size - 2], [8, $size - 1]];
    for ($i = 0; $i < 15; $i++) {
        $mat[$c1[$i][0]][$c1[$i][1]] = $fmtBits[$i];
        $mat[$c2[$i][0]][$c2[$i][1]] = $fmtBits[$i];
    }

    return $mat;
}

/**
 * Persian/Arabic contextual glyph shaping (UTF-8 -> Visual RTL Presentation Forms for GD imagettftext)
 */
function tikama_shape_persian_visual(string $text, bool $forceLtr = false): string
{
    $norm = str_replace(
        ["\u{0643}", "\u{064A}", "\u{0649}", "\u{200F}", "\u{200E}", "\r", "\t"],
        ["\u{06A9}", "\u{06CC}", "\u{06CC}", '', '', ' ', ' '],
        $text
    );
    if ($norm === '') {
        return '';
    }

    $hasRtl = (bool)preg_match('/[\x{0621}-\x{064A}\x{0671}-\x{06D5}\x{06EE}-\x{06FF}]/u', $norm);
    if ($forceLtr || !$hasRtl) {
        return $norm;
    }

    // Glyph map: [isolated, final, initial, medial]
    static $glyphs = [
        "\u{0621}" => ["\u{FE80}", "\u{FE80}", "\u{FE80}", "\u{FE80}"], // ء
        "\u{0622}" => ["\u{FE81}", "\u{FE82}", "\u{FE81}", "\u{FE82}"], // آ
        "\u{0623}" => ["\u{FE83}", "\u{FE84}", "\u{FE83}", "\u{FE84}"], // أ
        "\u{0624}" => ["\u{FE85}", "\u{FE86}", "\u{FE85}", "\u{FE86}"], // ؤ
        "\u{0625}" => ["\u{FE87}", "\u{FE88}", "\u{FE87}", "\u{FE88}"], // إ
        "\u{0626}" => ["\u{FE89}", "\u{FE8A}", "\u{FE8B}", "\u{FE8C}"], // ئ
        "\u{0627}" => ["\u{FE8D}", "\u{FE8E}", "\u{FE8D}", "\u{FE8E}"], // ا
        "\u{0628}" => ["\u{FE8F}", "\u{FE90}", "\u{FE91}", "\u{FE92}"], // ب
        "\u{0629}" => ["\u{FE93}", "\u{FE94}", "\u{FE93}", "\u{FE94}"], // ة
        "\u{062A}" => ["\u{FE95}", "\u{FE96}", "\u{FE97}", "\u{FE98}"], // ت
        "\u{062B}" => ["\u{FE99}", "\u{FE9A}", "\u{FE9B}", "\u{FE9C}"], // ث
        "\u{062C}" => ["\u{FE9D}", "\u{FE9E}", "\u{FE9F}", "\u{FEA0}"], // ج
        "\u{062D}" => ["\u{FEA1}", "\u{FEA2}", "\u{FEA3}", "\u{FEA4}"], // ح
        "\u{062E}" => ["\u{FEA5}", "\u{FEA6}", "\u{FEA7}", "\u{FEA8}"], // خ
        "\u{062F}" => ["\u{FEA9}", "\u{FEAA}", "\u{FEA9}", "\u{FEAA}"], // د
        "\u{0630}" => ["\u{FEAB}", "\u{FEAC}", "\u{FEAB}", "\u{FEAC}"], // ذ
        "\u{0631}" => ["\u{FEAD}", "\u{FEAE}", "\u{FEAD}", "\u{FEAE}"], // ر
        "\u{0632}" => ["\u{FEAF}", "\u{FEB0}", "\u{FEAF}", "\u{FEB0}"], // ز
        "\u{0633}" => ["\u{FEB1}", "\u{FEB2}", "\u{FEB3}", "\u{FEB4}"], // س
        "\u{0634}" => ["\u{FEB5}", "\u{FEB6}", "\u{FEB7}", "\u{FEB8}"], // ش
        "\u{0635}" => ["\u{FEB9}", "\u{FEBA}", "\u{FEBB}", "\u{FEBC}"], // ص
        "\u{0636}" => ["\u{FEBD}", "\u{FEBE}", "\u{FEBF}", "\u{FEC0}"], // ض
        "\u{0637}" => ["\u{FEC1}", "\u{FEC2}", "\u{FEC3}", "\u{FEC4}"], // ط
        "\u{0638}" => ["\u{FEC5}", "\u{FEC6}", "\u{FEC7}", "\u{FEC8}"], // ظ
        "\u{0639}" => ["\u{FEC9}", "\u{FECA}", "\u{FECB}", "\u{FECC}"], // ع
        "\u{063A}" => ["\u{FECD}", "\u{FECE}", "\u{FECF}", "\u{FED0}"], // غ
        "\u{0641}" => ["\u{FED1}", "\u{FED2}", "\u{FED3}", "\u{FED4}"], // ف
        "\u{0642}" => ["\u{FED5}", "\u{FED6}", "\u{FED7}", "\u{FED8}"], // ق
        "\u{0644}" => ["\u{FEDD}", "\u{FEDE}", "\u{FEDF}", "\u{FEE0}"], // ل
        "\u{0645}" => ["\u{FEE1}", "\u{FEE2}", "\u{FEE3}", "\u{FEE4}"], // م
        "\u{0646}" => ["\u{FEE5}", "\u{FEE6}", "\u{FEE7}", "\u{FEE8}"], // ن
        "\u{0647}" => ["\u{FEE9}", "\u{FEEA}", "\u{FEEB}", "\u{FEEC}"], // ه
        "\u{0648}" => ["\u{FEED}", "\u{FEEE}", "\u{FEED}", "\u{FEEE}"], // و
        "\u{067E}" => ["\u{FB56}", "\u{FB57}", "\u{FB58}", "\u{FB59}"], // پ
        "\u{0686}" => ["\u{FB7A}", "\u{FB7B}", "\u{FB7C}", "\u{FB7D}"], // چ
        "\u{0698}" => ["\u{FB8A}", "\u{FB8B}", "\u{FB8A}", "\u{FB8B}"], // ژ
        "\u{06A9}" => ["\u{FB8E}", "\u{FB8F}", "\u{FB90}", "\u{FB91}"], // ک
        "\u{06AF}" => ["\u{FB92}", "\u{FB93}", "\u{FB94}", "\u{FB95}"], // گ
        "\u{06CC}" => ["\u{FBFC}", "\u{FBFD}", "\u{FBFE}", "\u{FBFF}"], // ی
    ];

    static $nonConnectingNext = [
        "\u{0621}", "\u{0622}", "\u{0623}", "\u{0624}", "\u{0625}", "\u{0627}",
        "\u{0629}", "\u{062F}", "\u{0630}", "\u{0631}", "\u{0632}", "\u{0648}", "\u{0698}",
    ];
    static $laLigatures = [
        "\u{0622}" => ["\u{FEF5}", "\u{FEF6}"],
        "\u{0623}" => ["\u{FEF7}", "\u{FEF8}"],
        "\u{0625}" => ["\u{FEF9}", "\u{FEFA}"],
        "\u{0627}" => ["\u{FEFB}", "\u{FEFC}"],
    ];

    $shapeWord = static function (string $word) use ($glyphs, $nonConnectingNext, $laLigatures): string {
        $chars = preg_split('//u', $word, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $n = count($chars);
        $out = [];
        for ($i = 0; $i < $n; $i++) {
            $ch = $chars[$i];
            if ($ch === "\u{200C}") {
                continue;
            }
            if (!isset($glyphs[$ch])) {
                $out[] = $ch;
                continue;
            }

            $prev = ($i > 0) ? $chars[$i - 1] : '';
            $prevConnects = ($prev !== '' && $prev !== "\u{200C}" && isset($glyphs[$prev]) && !in_array($prev, $nonConnectingNext, true));

            if ($ch === "\u{0644}" && $i + 1 < $n && isset($laLigatures[$chars[$i + 1]])) {
                $lig = $laLigatures[$chars[$i + 1]];
                $out[] = $prevConnects ? $lig[1] : $lig[0];
                $i++;
                continue;
            }

            $next = ($i + 1 < $n) ? $chars[$i + 1] : '';
            $nextConnects = ($next !== '' && $next !== "\u{200C}" && isset($glyphs[$next]) && !in_array($ch, $nonConnectingNext, true));

            $form = 0;
            if ($prevConnects && $nextConnects) {
                $form = 3;
            } elseif ($prevConnects) {
                $form = 1;
            } elseif ($nextConnects) {
                $form = 2;
            }
            $out[] = $glyphs[$ch][$form];
        }
        return implode('', array_reverse($out));
    };

    preg_match_all(
        '/([\x{0621}-\x{064A}\x{0671}-\x{06D5}\x{06EE}-\x{06FF}\x{200C}\x{064B}-\x{065F}]+)|([۰-۹٠-٩]+(?:[:\/.,\-][۰-۹٠-٩]+)*)|([A-Za-z0-9]+(?:[\s:\/.,+\-_@#]*[A-Za-z0-9]+)*)|(\s+)|([^\s])/u',
        $norm,
        $matches,
        PREG_SET_ORDER
    );

    $mirrors = ['(' => ')', ')' => '(', '[' => ']', ']' => '[', '{' => '}', '}' => '{', '«' => '»', '»' => '«'];
    $runs = [];
    foreach ($matches as $m) {
        if (!empty($m[1])) {
            $runs[] = $shapeWord($m[1]);
        } elseif (!empty($m[2])) {
            $runs[] = $m[2];
        } elseif (!empty($m[3])) {
            $runs[] = $m[3];
        } elseif (!empty($m[4])) {
            $runs[] = ' ';
        } elseif (!empty($m[5])) {
            $runs[] = $mirrors[$m[5]] ?? $m[5];
        }
    }
    return implode('', array_reverse($runs));
}

function tikama_gd_measure_width(string $font, float $sizePx, string $visualText): int
{
    if ($visualText === '' || !is_file($font)) {
        return 0;
    }
    $box = @imagettfbbox($sizePx, 0, $font, $visualText);
    if (!is_array($box)) {
        return (int)(mb_strlen($visualText, 'UTF-8') * $sizePx * 0.55);
    }
    return (int)abs($box[2] - $box[0]);
}

function tikama_gd_draw_aligned(
    $img,
    string $font,
    float $sizePx,
    int $color,
    string $logicalText,
    int $boxLeft,
    int $boxWidth,
    int $topY,
    string $align = 'right',
    bool $forceLtr = false
): void {
    $visual = tikama_shape_persian_visual($logicalText, $forceLtr);
    if ($visual === '' || !is_file($font)) {
        return;
    }
    $w = tikama_gd_measure_width($font, $sizePx, $visual);
    if ($w > $boxWidth && $boxWidth > 30) {
        $chars = preg_split('//u', $logicalText, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        while (count($chars) > 3 && $w > $boxWidth) {
            array_pop($chars);
            $cand = implode('', $chars) . '…';
            $visual = tikama_shape_persian_visual($cand, $forceLtr);
            $w = tikama_gd_measure_width($font, $sizePx, $visual);
        }
    }
    $x = $boxLeft;
    if ($align === 'right') {
        $x = $boxLeft + $boxWidth - $w;
    } elseif ($align === 'center') {
        $x = (int)($boxLeft + ($boxWidth - $w) / 2);
    }
    $baselineY = (int)($topY + $sizePx);
    @imagettftext($img, $sizePx, 0, $x, $baselineY, $color, $font, $visual);
}

function tikama_gd_wrap_lines(string $font, float $sizePx, string $text, int $maxW, int $maxLines = 12): array
{
    $clean = trim(preg_replace('/\s+/u', ' ', $text) ?? '');
    if ($clean === '') {
        return [];
    }
    $words = explode(' ', $clean);
    $lines = [];
    $cur = '';
    foreach ($words as $w) {
        $cand = $cur !== '' ? ($cur . ' ' . $w) : $w;
        $vw = tikama_gd_measure_width($font, $sizePx, tikama_shape_persian_visual($cand));
        if ($vw <= $maxW || $cur === '') {
            $cur = $cand;
        } else {
            $lines[] = $cur;
            $cur = $w;
            if (count($lines) >= $maxLines - 1) {
                break;
            }
        }
    }
    if ($cur !== '' && count($lines) < $maxLines) {
        $lines[] = $cur;
    }
    return $lines;
}

function tikama_build_tickets_pdf_bytes(array $tickets): string
{
    if (!extension_loaded('gd')) {
        throw new RuntimeException('افزونه GD برای تولید بلیت PDF فعال نیست.');
    }
    if (empty($tickets)) {
        throw new RuntimeException('هیچ بلیتی برای تولید PDF یافت نشد.');
    }

    $rootDir = tikama_root_dir();
    $fontRegCandidates = [
        $rootDir . '/server/fonts/Vazirmatn-Regular.ttf',
        $rootDir . '/assets/fonts/Vazirmatn-Regular.ttf',
    ];
    $fontBoldCandidates = [
        $rootDir . '/server/fonts/Vazirmatn-Bold.ttf',
        $rootDir . '/assets/fonts/Vazirmatn-Bold.ttf',
    ];
    $fontReg = '';
    foreach ($fontRegCandidates as $c) {
        if (is_file($c)) {
            $fontReg = $c;
            break;
        }
    }
    $fontBold = $fontReg;
    foreach ($fontBoldCandidates as $c) {
        if (is_file($c)) {
            $fontBold = $c;
            break;
        }
    }

    $tplPath = '';
    foreach ([
        $rootDir . '/public/assets/aistudio/TIKAMA_ticket_template_T_logo_40e674a9.png',
        $rootDir . '/assets/aistudio/TIKAMA_ticket_template_T_logo_40e674a9.png',
    ] as $p) {
        if (is_file($p)) {
            $tplPath = $p;
            break;
        }
    }

    $pagesJpeg = [];
    foreach ($tickets as $ticket) {
        $W = 1920;
        $BASE_H = 819;

        // Parse pre-show notice
        $noticeHtml = trim((string)($ticket['pre_show_notice_html'] ?? ''));
        $noticeLinesAll = [];
        if ($noticeHtml !== '') {
            $withBreaks = preg_replace('/<br\s*\/?>|<\/(p|div|h[1-4]|li)>/i', "\n", $noticeHtml) ?? $noticeHtml;
            $withBreaks = preg_replace('/<li[^>]*>/i', "\n• ", $withBreaks) ?? $withBreaks;
            $plainNotice = html_entity_decode(strip_tags($withBreaks), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            foreach (explode("\n", $plainNotice) as $nl) {
                $nlClean = trim(preg_replace('/\s+/u', ' ', $nl) ?? '');
                if ($nlClean !== '') {
                    foreach (tikama_gd_wrap_lines($fontReg, 20.0, $nlClean, 1740, 14) as $wl) {
                        if (count($noticeLinesAll) < 14) {
                            $noticeLinesAll[] = $wl;
                        }
                    }
                }
            }
        }

        $noticeH = !empty($noticeLinesAll) ? (105 + count($noticeLinesAll) * 38 + 36) : 0;
        $H = $noticeH > 0 ? ($BASE_H + 14 + $noticeH + 24) : $BASE_H;

        $img = imagecreatetruecolor($W, $H);
        $bgBlack = imagecolorallocate($img, 1, 1, 5);
        imagefill($img, 0, 0, $bgBlack);

        if ($tplPath !== '') {
            $tplImg = @imagecreatefrompng($tplPath);
            if ($tplImg) {
                imagecopyresampled($img, $tplImg, 0, 0, 0, 0, $W, $BASE_H, imagesx($tplImg), imagesy($tplImg));
                imagedestroy($tplImg);
            }
        } else {
            $navy = imagecolorallocate($img, 2, 9, 32);
            imagefilledrectangle($img, 24, 24, $W - 24, $BASE_H - 24, $navy);
        }

        $white = imagecolorallocate($img, 255, 255, 255);
        $light = imagecolorallocate($img, 226, 232, 240);
        $softBlue = imagecolorallocate($img, 147, 197, 253);
        $borderBlue = imagecolorallocate($img, 56, 90, 186);
        $darkText = imagecolorallocate($img, 15, 23, 42);
        $navyBox = imagecolorallocate($img, 2, 9, 32);

        $catName = trim((string)($ticket['category_name'] ?? ''));
        $catSlug = strtolower(trim((string)($ticket['category_slug'] ?? '')));
        $catLabel = ($catSlug === 'theater' || $catName === 'تئاتر') ? 'نمایش' : ($catName ?: 'رویداد');

        $infoLeft = 688;
        $infoRight = 1298;
        $infoW = $infoRight - $infoLeft;

        // Category & Event Title
        tikama_gd_draw_aligned($img, $fontReg, 26, $light, $catLabel, $infoLeft, $infoW, 134, 'right');

        $title = trim((string)($ticket['event_title'] ?? 'رویداد تیکاما'));
        $titleSize = 62;
        foreach ([62, 52, 42, 34, 28] as $cand) {
            if (tikama_gd_measure_width($fontBold, (float)$cand, tikama_shape_persian_visual($title)) <= $infoW) {
                $titleSize = $cand;
                break;
            }
            $titleSize = 28;
        }
        tikama_gd_draw_aligned($img, $fontBold, (float)$titleSize, $white, $title, $infoLeft, $infoW, $titleSize >= 56 ? 196 : 214, 'right');

        // Date, Time, Venue
        $dateParts = tikama_format_jalali_session_date((string)($ticket['session_date'] ?? ''), (string)($ticket['jalali_date'] ?? ''));
        $dateLine = trim($dateParts['weekdayFa'] . ' ' . $dateParts['fullDateFa']);
        $timeLine = 'ساعت ' . tikama_to_persian_digits((string)($ticket['start_time'] ?? '—'));
        $venueLine = trim((string)($ticket['venue_name'] ?? ''));
        if (!empty($ticket['city']) && !str_contains($venueLine, (string)$ticket['city'])) {
            $venueLine .= '، ' . $ticket['city'];
        }
        $addrRaw = trim((string)($ticket['venue_address'] ?? ''));
        $yShift = $addrRaw !== '' ? -14 : 0;

        $metaLeft = 688;
        $metaW = 1236 - $metaLeft;
        tikama_gd_draw_aligned($img, $fontBold, 23, $white, $dateLine, $metaLeft, $metaW, 380 + $yShift, 'right');
        tikama_gd_draw_aligned($img, $fontBold, 23, $white, $timeLine, $metaLeft, $metaW, 462 + $yShift, 'right');
        tikama_gd_draw_aligned($img, $fontBold, 22, $white, $venueLine ?: 'محل اجرا', $metaLeft, $metaW, 540 + $yShift, 'right');

        if ($addrRaw !== '') {
            imageline($img, 790, 594, 1298, 594, $borderBlue);
            tikama_gd_draw_aligned($img, $fontBold, 16, $softBlue, 'نشانی محل اجرا', 758, 540, 606, 'right');
            $addrLines = tikama_gd_wrap_lines($fontReg, 16, $addrRaw, 540, 3);
            $ay = 640;
            foreach ($addrLines as $al) {
                tikama_gd_draw_aligned($img, $fontReg, 16, $light, $al, 758, 540, $ay, 'right');
                $ay += 30;
            }
        }

        // Row & Seat (strictly «—» for free seating / capacity!)
        $saleType = (string)($ticket['sale_type'] ?? '');
        $hasSeatMap = isset($ticket['event_has_seat_map']) ? (int)$ticket['event_has_seat_map'] : 1;
        $rRaw = trim((string)($ticket['row_label'] ?? ''));
        $sRaw = trim((string)($ticket['seat_number'] ?? ''));
        $lblRaw = trim((string)($ticket['seat_label'] ?? ''));

        $isFree = ($saleType === 'capacity') || ($hasSeatMap === 0)
            || ($rRaw === '—' && $sRaw === '—')
            || str_contains($lblRaw, 'آزاد')
            || ($rRaw === '' && $sRaw === '');

        $dispRow = $isFree ? '—' : tikama_to_persian_digits($rRaw ?: '—');
        $dispSeat = $isFree ? '—' : tikama_to_persian_digits($sRaw ?: $lblRaw ?: '—');

        tikama_gd_draw_aligned($img, $fontBold, $dispSeat === '—' ? 42 : 34, $white, $dispSeat, 279, 136, 650, 'center');
        tikama_gd_draw_aligned($img, $fontBold, $dispRow === '—' ? 42 : 34, $white, $dispRow, 600, 130, 650, 'center');

        // Right Stub: «کد رزرو», 8-digit code (ASCII LTR), & scannable QR code
        $displayCode = trim((string)($ticket['ticket_number'] ?: $ticket['ticket_code'] ?: '00000000'));
        tikama_gd_draw_aligned($img, $fontBold, 26, $darkText, 'کد رزرو', 1411, 460, 56, 'center');
        tikama_gd_draw_aligned($img, $fontBold, 30, $darkText, $displayCode, 1411, 460, 120, 'center', true);

        $qrMat = tikama_qr_matrix((string)($ticket['qr_token'] ?? $displayCode));
        $mSize = count($qrMat);
        $qrTargetSize = 296;
        $qrCenterX = 1641;
        $qrCenterY = 383;
        $qrLeft = (int)($qrCenterX - $qrTargetSize / 2);
        $qrTop = (int)($qrCenterY - $qrTargetSize / 2);
        imagefilledrectangle($img, $qrLeft - 10, $qrTop - 10, $qrLeft + $qrTargetSize + 10, $qrTop + $qrTargetSize + 10, $white);
        $black = imagecolorallocate($img, 0, 0, 0);
        $modPx = $qrTargetSize / $mSize;
        for ($r = 0; $r < $mSize; $r++) {
            for ($c = 0; $c < $mSize; $c++) {
                if (!empty($qrMat[$r][$c])) {
                    $x1 = (int)floor($qrLeft + $c * $modPx);
                    $y1 = (int)floor($qrTop + $r * $modPx);
                    $x2 = (int)ceil($qrLeft + ($c + 1) * $modPx) - 1;
                    $y2 = (int)ceil($qrTop + ($r + 1) * $modPx) - 1;
                    imagefilledrectangle($img, $x1, $y1, $x2, $y2, $black);
                }
            }
        }

        // Optional «پیش از اجرا بخوانید» card
        if ($noticeH > 0) {
            $cardTop = $BASE_H + 14;
            imagefilledrectangle($img, 30, $cardTop, $W - 30, $cardTop + $noticeH, $navyBox);
            imagerectangle($img, 30, $cardTop, $W - 30, $cardTop + $noticeH, $borderBlue);
            tikama_gd_draw_aligned($img, $fontBold, 22, $softBlue, 'پیش از اجرا بخوانید', 70, $W - 140, $cardTop + 26, 'right');
            imageline($img, 70, $cardTop + 78, $W - 70, $cardTop + 78, $borderBlue);
            $ny = $cardTop + 98;
            foreach ($noticeLinesAll as $nl) {
                tikama_gd_draw_aligned($img, $fontReg, 20, $light, $nl, 70, $W - 140, $ny, 'right');
                $ny += 38;
            }
        }

        ob_start();
        imagejpeg($img, null, 92);
        $jpegBytes = (string)ob_get_clean();
        imagedestroy($img);

        $pagesJpeg[] = [
            'wPt' => $W * 0.375,
            'hPt' => $H * 0.375,
            'pxW' => $W,
            'pxH' => $H,
            'jpeg' => $jpegBytes,
        ];
    }

    // Build standard multi-page %PDF-1.4 document with JPEG XObjects
    $objs = [];
    $addObj = static function (string $body) use (&$objs): int {
        $objs[] = $body;
        return count($objs);
    };

    $catalogId = $addObj(''); // 1
    $pagesId = $addObj('');   // 2
    $pageIds = [];

    foreach ($pagesJpeg as $idx => $p) {
        $imgData = $p['jpeg'];
        $imgObjId = $addObj(
            "<< /Type /XObject /Subtype /Image /Width {$p['pxW']} /Height {$p['pxH']} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " . strlen($imgData) . " >>\nstream\n{$imgData}\nendstream"
        );
        $wStr = number_format($p['wPt'], 3, '.', '');
        $hStr = number_format($p['hPt'], 3, '.', '');
        $contentStream = "q\n{$wStr} 0 0 {$hStr} 0 0 cm\n/Im{$idx} Do\nQ\n";
        $contentId = $addObj(
            "<< /Length " . strlen($contentStream) . " >>\nstream\n{$contentStream}endstream"
        );
        $pageId = $addObj(
            "<< /Type /Page /Parent {$pagesId} 0 R /MediaBox [0 0 {$wStr} {$hStr}] /Resources << /XObject << /Im{$idx} {$imgObjId} 0 R >> >> /Contents {$contentId} 0 R >>"
        );
        $pageIds[] = $pageId;
    }

    $kidsRefs = implode(' ', array_map(static fn (int $id) => "{$id} 0 R", $pageIds));
    $objs[0] = "<< /Type /Catalog /Pages {$pagesId} 0 R >>";
    $objs[1] = "<< /Type /Pages /Kids [{$kidsRefs}] /Count " . count($pageIds) . " >>";

    $pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    $offsets = [0];
    foreach ($objs as $i => $body) {
        $offsets[$i + 1] = strlen($pdf);
        $pdf .= ($i + 1) . " 0 obj\n{$body}\nendobj\n";
    }
    $xrefPos = strlen($pdf);
    $pdf .= "xref\n0 " . (count($objs) + 1) . "\n";
    $pdf .= "0000000000 65535 f \n";
    for ($i = 1; $i <= count($objs); $i++) {
        $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
    }
    $pdf .= "trailer\n<< /Size " . (count($objs) + 1) . " /Root {$catalogId} 0 R >>\nstartxref\n{$xrefPos}\n%%EOF";

    return $pdf;
}

function tikama_stream_pdf_bytes(string $pdfBytes, string $filename): never
{
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Content-Type: application/pdf');
    header('Content-Disposition: attachment; filename="' . basename($filename) . '"');
    header('Content-Length: ' . strlen($pdfBytes));
    header('Cache-Control: no-store');
    echo $pdfBytes;
    exit;
}
