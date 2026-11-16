/* Sparkz Hub — Masterlist Excel (.xlsx) export builder.
 *
 * Pure function: buildWorkbook(ExcelJS, data, helpers) returns an ExcelJS
 * workbook with one worksheet per country group, styled like the user's
 * master sheet. No DOM and no storage access, so it can be tested in Node.
 * js/settings.js handles the lazy ExcelJS load, the download and the toasts.
 *
 * data = { batches, entries, prefixes }   — everything, unfiltered
 * helpers = { entryTotalWithFee, memberForItem, memberTextColor }
 *
 * Exposed as window.SparkzMasterlistExport (like js/isf-export.js).
 */
const SparkzMasterlistExport = (() => {
  const TAB_INVALID = /[\\/?*[\]:]/g;
  const GROUP_ORDER = ['KR', 'CN', 'JP'];
  const GROUP_TAB = { KR: 'Yangdo (KR)', CN: 'Xianyu (CN)', JP: 'Mercari (JP)' };
  const GROUP_BANNER = { KR: 'YANGDO CLAIMS', CN: 'XIANYU CLAIMS', JP: 'MERCARI CLAIMS' };

  const FONT_NAME = 'Reddit Sans';
  const BANNER_FILL = 'FFC8FBEE';
  const HEADER_FILL = 'FFF4DEE2';
  const SHIPPING_SUB_FILL = 'FFFFF1F4';
  const BORDER_COLOR = 'FFC27BA0';
  const ORDER_CODE_COLOR = 'FF434343';
  const LAST_COL = 13; // M
  const COLUMN_WIDTHS = [18, 16, 28, 32, 6, 11, 10, 13, 13, 14, 13, 16, 36];

  const PAYMENT_STYLES = {
    Paid: { fill: 'FFD5EFE2', fontColor: 'FF137A55', bold: true },
    Pending: { fill: 'FFFFE3C2', fontColor: 'FFA05A00' },
    Cancelled: { fill: 'FFE5E5E5', fontColor: 'FF666666' },
  };

  const PARCEL_STATUS_STYLES = {
    'Arrived in PH': { fill: 'FFE9DDF7', fontColor: 'FF6B3FA0' },
    'Arrived in KR': { fill: 'FFDDF1FB', fontColor: 'FF0A5C82' },
    'Arrived in CN': { fill: 'FFDDF1FB', fontColor: 'FF0A5C82' },
    'Arrived in JP': { fill: 'FFDDF1FB', fontColor: 'FF0A5C82' },
    Secured: { fill: 'FFFFF3B4', fontColor: 'FF6B5A00' },
  };

  const groupOfCode = (code) => String(code).split('-')[0].toUpperCase().replace(/\d+$/, '');

  const argb = (hex) => {
    let h = String(hex).trim().replace(/^#/, '').toUpperCase();
    if (/^[0-9A-F]{6}$/.test(h)) h = 'FF' + h;
    if (!/^[0-9A-F]{8}$/.test(h)) throw new Error('Bad color: ' + hex);
    return h;
  };

  const fillRgb = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });

  const borderThin = () => {
    const c = argb(BORDER_COLOR);
    return {
      top: { style: 'thin', color: { argb: c } },
      bottom: { style: 'thin', color: { argb: c } },
      left: { style: 'thin', color: { argb: c } },
      right: { style: 'thin', color: { argb: c } },
    };
  };

  const styleCell = (cell, style = {}) => {
    if (style.font) cell.font = style.font;
    if (style.fill) cell.fill = style.fill;
    if (style.align) cell.alignment = style.align;
    if (style.border) cell.border = style.border;
    if (style.numFmt !== undefined) cell.numFmt = style.numFmt;
  };

  const center = { horizontal: 'center', vertical: 'middle', wrapText: true };

  /* Merge a rectangular range, styling every cell in it. Single-cell ranges
     are styled without merging: merging one cell throws. */
  const mergeRange = (worksheet, top, left, bottom, right, { value, style } = {}) => {
    if (top > bottom || left > right) return;
    if (top !== bottom || left !== right) worksheet.mergeCells(top, left, bottom, right);
    const anchor = worksheet.getCell(top, left);
    if (value !== undefined) anchor.value = value;
    if (style) {
      for (let row = top; row <= bottom; row++) {
        for (let col = left; col <= right; col++) {
          styleCell(worksheet.getCell(row, col), style);
        }
      }
    }
  };

  const sanitizeTabName = (name) => String(name ?? '').replace(TAB_INVALID, '').slice(0, 31) || 'Sheet';

  /* Tab names must be unique: suffix ' (2)', ' (3)… on collision. */
  const uniqueTabName = (name, used) => {
    let base = sanitizeTabName(name);
    if (!used.has(base)) { used.add(base); return base; }
    for (let n = 2; n <= 100; n++) {
      const candidate = sanitizeTabName(`${name} (${n})`);
      if (!used.has(candidate)) { used.add(candidate); return candidate; }
    }
    const candidate = `Sheet${used.size + 1}`;
    used.add(candidate);
    return candidate;
  };

  const labelForGroup = (group, prefixes) => {
    const prefix = prefixes.find((p) => groupOfCode(p.prefix) === group);
    return prefix && prefix.label ? prefix.label : group;
  };

  /* Split a code into [prefix, number], e.g. 'KR2-001' -> ['KR2', 1]. */
  const orderParts = (code) => {
    const m = String(code).match(/^(.*?)-(\d+)$/);
    return m ? [m[1], Number(m[2])] : [String(code), 0];
  };

  const groupSort = (a, b) => {
    const oa = GROUP_ORDER.indexOf(a);
    const ob = GROUP_ORDER.indexOf(b);
    if (oa >= 0 && ob >= 0) return oa - ob;
    if (oa >= 0) return -1;
    if (ob >= 0) return 1;
    return a < b ? -1 : a > b ? 1 : 0;
  };

  const baseStyle = () => ({
    font: { name: FONT_NAME, size: 11 },
    align: center,
    border: borderThin(),
  });

  const headerStyle = (fillHex) => ({
    font: { name: FONT_NAME, bold: true },
    align: center,
    fill: fillRgb(fillHex),
    border: borderThin(),
  });

  const paymentStyle = (status) => {
    const s = PAYMENT_STYLES[status];
    const style = {
      ...baseStyle(),
      font: { name: FONT_NAME, size: 11, color: { argb: s ? s.fontColor : 'FF000000' }, bold: Boolean(s && s.bold) },
    };
    if (s) style.fill = fillRgb(s.fill);
    return style;
  };

  const parcelStatusStyle = (status) => {
    const s = PARCEL_STATUS_STYLES[status];
    const style = baseStyle();
    if (s) {
      style.fill = fillRgb(s.fill);
      style.font = { name: FONT_NAME, size: 11, color: { argb: s.fontColor } };
    }
    return style;
  };

  const memberStyle = (member, memberTextColor) => {
    const hex = String(member.color || '').replace(/^#/, '');
    return {
      ...baseStyle(),
      fill: fillRgb('FF' + hex),
      font: { name: FONT_NAME, size: 11, color: { argb: argb(memberTextColor(member.color)) } },
    };
  };

  const buildSheet = (ws, groupBatches, entries, banner, helpers) => {
    const { entryTotalWithFee, memberForItem, memberTextColor } = helpers || {};
    COLUMN_WIDTHS.forEach((width, index) => { ws.getColumn(index + 1).width = width; });

    /* Row 1: banner. */
    mergeRange(ws, 1, 1, 1, LAST_COL, {
      value: banner,
      style: {
        font: { name: FONT_NAME, bold: true, size: 24 },
        fill: fillRgb(BANNER_FILL),
        align: { horizontal: 'center', vertical: 'middle' },
      },
    });
    ws.getRow(1).height = 48;

    /* Rows 2-3: headers. */
    ['Order Code', 'Username', 'Items / Claims', 'Member', 'Qty.', 'Price (ea)', 'Fees', 'Total', 'Payment'].forEach(
      (title, index) => {
        mergeRange(ws, 2, index + 1, 3, index + 1, { value: title, style: headerStyle(HEADER_FILL) });
      },
    );
    mergeRange(ws, 2, 10, 2, 12, { value: 'Shipping', style: headerStyle(HEADER_FILL) });
    ['Status', 'Payment', 'Local Tracking'].forEach((title, index) => {
      const cell = ws.getCell(3, 10 + index);
      cell.value = title;
      styleCell(cell, headerStyle(SHIPPING_SUB_FILL));
    });
    mergeRange(ws, 2, 13, 3, 13, { value: 'Remarks', style: headerStyle(HEADER_FILL) });

    let r = 4;
    groupBatches.forEach((batch) => {
      const parcelEntries = entries.filter((e) => e.orderCode === batch.code);
      const itemRows = parcelEntries.reduce((sum, e) => sum + ((e.items || []).length), 0);
      const rows = Math.max(1, itemRows);
      const pStart = r;
      const pEnd = r + rows - 1;

      /* Base style for every data cell of the parcel block. */
      for (let rr = pStart; rr <= pEnd; rr++) {
        for (let c = 1; c <= LAST_COL; c++) styleCell(ws.getCell(rr, c), baseStyle());
      }

      /* A: order code, merged down the parcel's rows. */
      mergeRange(ws, pStart, 1, pEnd, 1, {
        value: batch.code,
        style: {
          ...baseStyle(),
          font: { name: FONT_NAME, bold: true, size: 15, color: { argb: ORDER_CODE_COLOR } },
        },
      });
      /* C: parcel description, merged down the parcel's rows. */
      mergeRange(ws, pStart, 3, pEnd, 3, { value: batch.description || '', style: baseStyle() });
      /* G: parcel fee, merged down the parcel's rows. */
      mergeRange(ws, pStart, 7, pEnd, 7, {
        value: Number(batch.fee) || 0,
        style: { ...baseStyle(), numFmt: '[$₱]#,##0.00' },
      });

      let cursor = pStart;
      parcelEntries.forEach((entry) => {
        const items = entry.items || [];
        const blockRows = Math.max(1, items.length);
        const eStart = cursor;
        const eEnd = cursor + blockRows - 1;

        items.forEach((item, i) => {
          const row = eStart + i;
          const dCell = ws.getCell(row, 4);
          dCell.value = item.name;
          const member = memberForItem ? memberForItem(item.name) : null;
          styleCell(dCell, member ? memberStyle(member, memberTextColor) : baseStyle());
          ws.getCell(row, 5).value = Number(item.qty) || 0;
          ws.getCell(row, 6).value = Number(item.price) || 0;
          styleCell(ws.getCell(row, 6), { ...baseStyle(), numFmt: '[$₱]#,##0.00' });
        });

        /* B username, H total, I payment, J parcel status, M remarks, merged
           down the entry's item rows (no merge when the entry has one row). */
        mergeRange(ws, eStart, 2, eEnd, 2, { value: entry.username, style: baseStyle() });
        mergeRange(ws, eStart, 8, eEnd, 8, {
          value: entryTotalWithFee ? entryTotalWithFee(entry) : 0,
          style: { ...baseStyle(), numFmt: '[$₱]#,##0.00' },
        });
        mergeRange(ws, eStart, 9, eEnd, 9, { value: entry.paymentStatus, style: paymentStyle(entry.paymentStatus) });
        /* Shipping status is per parcel: every buyer of the Order Code shows
           the batch's parcel status. */
        const parcelStatus = (batch && batch.parcelStatus) || 'Secured';
        mergeRange(ws, eStart, 10, eEnd, 10, { value: parcelStatus, style: parcelStatusStyle(parcelStatus) });
        mergeRange(ws, eStart, 13, eEnd, 13, { value: entry.remarks || '', style: baseStyle() });

        cursor = eEnd + 1;
      });

      r = pEnd + 1;
    });

    ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 3 }];
    ws.pageSetup.orientation = 'landscape';
    ws.pageSetup.fitToPage = true;
    ws.pageSetup.fitToWidth = 1;
    ws.pageSetup.fitToHeight = 0;
  };

  const buildWorkbook = (ExcelJS, data, helpers) => {
    if (!ExcelJS || typeof ExcelJS.Workbook !== 'function') {
      throw new Error('ExcelJS is required');
    }
    const { batches = [], entries = [], prefixes = [] } = data || {};
    const workbook = new ExcelJS.Workbook();

    /* One tab per group that has at least one parcel: KR, CN, JP, then the
       rest alphabetically. */
    const groups = [...new Set(batches.map((b) => groupOfCode(b.code)).filter(Boolean))].sort(groupSort);
    const used = new Set();
    groups.forEach((group) => {
      const tabName = uniqueTabName(GROUP_TAB[group] || labelForGroup(group, prefixes) || group, used);
      const banner = GROUP_BANNER[group] || tabName;
      const groupBatches = batches
        .filter((b) => groupOfCode(b.code) === group)
        .sort((a, b) => {
          const [ap, an] = orderParts(a.code);
          const [bp, bn] = orderParts(b.code);
          if (ap !== bp) return ap < bp ? -1 : ap > bp ? 1 : 0;
          return an - bn;
        });
      const ws = workbook.addWorksheet(tabName);
      buildSheet(ws, groupBatches, entries, banner, helpers);
    });

    return workbook;
  };

  return { buildWorkbook };
})();

if (typeof window !== 'undefined') window.SparkzMasterlistExport = SparkzMasterlistExport;
