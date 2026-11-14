/* Sparkz Hub — ISF Excel (.xlsx) export builder.
 *
 * Pure function: buildWorkbook(ExcelJS, sheet, viewData, entries, helpers)
 * returns an ExcelJS workbook with two worksheets ("<Mon> Total" and
 * "<Mon> Breakdown"). No DOM and no storage access, so it can be tested in
 * Node. js/isf.js handles the lazy ExcelJS load, the download and the toasts.
 *
 * helpers.normalizeUsername — optional; defaults to the same normalization as
 * computeIsfSheet (trimmed, leading @ removed, lowercased).
 *
 * Color note: ExcelJS needs 8-digit ARGB with no '#' (e.g. 'FFEAD1DC'). Every
 * color passed to a fill, font or border goes through argb() first.
 */
const SparkzIsfExport = (() => {
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const TAB_INVALID = /[\\/?*[\]]/g;
  const PASTEL_FILLS = ['#EAD1DC', '#D9D2E9', '#FCE5CD', '#D0E0E3', '#FFF2CC'];
  const STATUS_FILLS = { Paid: '#B6D7A8', 'OC Sent': '#9FC5E8', Pending: '#FFF2CC' };
  const UNKNOWN_STATUS_FILL = '#EEEEEE';
  const MIN_BLOCK_ROWS = 14;
  const DATA_ROW_HEIGHT = 20;

  const defaultNormalizeUsername = (username) =>
    String(username ?? '').trim().replace(/^@+/, '').toLowerCase();

  /* Normalize '#RRGGBB' / 'RRGGBB' / 'RRGGBBAA' to 8-digit ARGB, no '#'. */
  const argb = (hex) => {
    let h = String(hex).trim().replace(/^#/, '').toUpperCase();
    if (/^[0-9A-F]{6}$/.test(h)) h = 'FF' + h;
    if (!/^[0-9A-F]{8}$/.test(h)) throw new Error('Bad color: ' + hex);
    return h;
  };

  const DARK_FONT = { argb: argb('1F1F1F') };

  /* Parse 'YYYY-MM-DD' (UTC-safe) or fall back to a Date. */
  const isoParts = (value) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ''));
    if (match) return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() }
      : null;
  };

  const validParts = (parts) => Boolean(parts) &&
    Number.isFinite(parts.y) && parts.y >= 1 &&
    parts.m >= 1 && parts.m <= 12 &&
    parts.d >= 1 && parts.d <= 31;

  /* 3-letter month of sheet.dop, or of sheet.createdAt when there is no dop. */
  const tabMonth = (sheet) => {
    const parts = isoParts(sheet && sheet.dop) || isoParts(sheet && sheet.createdAt);
    return validParts(parts) ? SHORT_MONTHS[parts.m - 1] : 'ISF';
  };

  const sanitizeTabName = (name) => String(name ?? '').replace(TAB_INVALID, ' ').slice(0, 31) || 'Sheet';

  const fillRgb = (hex) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });

  const borderThin = (color = 'D9D9D9') => {
    const c = argb(color);
    return {
      top: { style: 'thin', color: { argb: c } },
      bottom: { style: 'thin', color: { argb: c } },
      left: { style: 'thin', color: { argb: c } },
      right: { style: 'thin', color: { argb: c } },
    };
  };

  const borderMedium = (color = '4A86E8') => {
    const c = argb(color);
    return {
      top: { style: 'medium', color: { argb: c } },
      bottom: { style: 'medium', color: { argb: c } },
      left: { style: 'medium', color: { argb: c } },
      right: { style: 'medium', color: { argb: c } },
    };
  };

  const styleCell = (cell, style = {}) => {
    if (style.font) cell.font = style.font;
    if (style.fill) cell.fill = style.fill;
    if (style.align) cell.alignment = style.align;
    if (style.border) cell.border = style.border;
    if (style.numFmt !== undefined) cell.numFmt = style.numFmt;
  };

  const center = { horizontal: 'center', vertical: 'middle' };

  /* Merge a rectangular range and style every cell in it (fills/fonts/alignments
     are seamless across merged cells). Borders are deliberately excluded here:
     use borderRange for outline borders so merged cells don't show internal
     grid lines. Single-cell ranges are styled without merging. */
  const mergeRange = (worksheet, top, left, bottom, right, { value, style } = {}) => {
    if (top > bottom || left > right) return;
    if (top !== bottom || left !== right) worksheet.mergeCells(top, left, bottom, right);
    const anchor = worksheet.getCell(top, left);
    if (value !== undefined) anchor.value = value;
    if (style) {
      const { border, ...rest } = style;
      for (let row = top; row <= bottom; row++) {
        for (let col = left; col <= right; col++) {
          styleCell(worksheet.getCell(row, col), rest);
        }
      }
    }
  };

  /* Outline border on a rectangular range: each side only on the cells facing
     outwards, so the range looks like one bordered cell. */
  const borderRange = (worksheet, top, left, bottom, right, sides) => {
    for (let row = top; row <= bottom; row++) {
      for (let col = left; col <= right; col++) {
        const cell = worksheet.getCell(row, col);
        const border = {};
        if (row === top && sides.top) border.top = sides.top;
        if (row === bottom && sides.bottom) border.bottom = sides.bottom;
        if (col === left && sides.left) border.left = sides.left;
        if (col === right && sides.right) border.right = sides.right;
        if (Object.keys(border).length) cell.border = border;
      }
    }
  };

  /* ---------- Tab 1: "<Mon> Total" ---------- */

  const buildTotalTab = (workbook, sheet, viewData) => {
    const types = viewData.types || [];
    const lastCol = 1 + types.length * 2 + 3; // username, qty/total pairs, remarks, total, status
    const widths = [22];
    types.forEach(() => { widths.push(14); widths.push(16); });
    widths.push(24, 14, 14); // remarks, total, status

    const ws = workbook.addWorksheet(sanitizeTabName(`${tabMonth(sheet)} Total`));
    widths.forEach((width, index) => { ws.getColumn(index + 1).width = width; });
    const totalWidth = widths.reduce((sum, width) => sum + width, 0);

    const thinBorder = borderThin();
    const header = (cell, value, fillHex, font) => {
      cell.value = value;
      styleCell(cell, {
        border: thinBorder,
        align: { horizontal: 'center', vertical: 'middle', wrapText: true },
        fill: fillRgb(fillHex),
        font: font || { bold: true, color: DARK_FONT },
      });
    };

    let r = 1;

    mergeRange(ws, r, 1, r, lastCol, {
      value: String(sheet.title ?? '').toUpperCase(),
      style: { font: { bold: true, size: 20, color: DARK_FONT }, fill: fillRgb('FFF2CC'), align: center },
    });
    ws.getRow(r).height = 36;
    r++;

    if (sheet.dop) {
      const parts = isoParts(sheet.dop);
      const dopText = validParts(parts)
        ? `DOP: ${LONG_MONTHS[parts.m - 1].toUpperCase()} ${parts.d}, ${parts.y}`
        : `DOP: ${String(sheet.dop)}`;
      mergeRange(ws, r, 1, r, lastCol, {
        value: dopText,
        style: { font: { bold: true, size: 18, color: DARK_FONT }, fill: fillRgb('CFE2F3'), align: center },
      });
      ws.getRow(r).height = 32;
      r++;
    }

    if (sheet.note) {
      const noteText = String(sheet.note);
      mergeRange(ws, r, 1, r, lastCol, {
        value: noteText,
        style: { font: { bold: true, size: 10, color: DARK_FONT }, fill: fillRgb('FFF2CC'), align: { horizontal: 'center', vertical: 'top', wrapText: true } },
      });
      const charsPerLine = Math.max(8, Math.floor(totalWidth));
      const lines = Math.max(1, Math.ceil(noteText.length / charsPerLine));
      ws.getRow(r).height = Math.max(18, lines * 13 + 6);
      r++;
    }

    const headerRow = r;
    let col = 1;
    header(ws.getCell(r, col), 'USERNAME', '6D9EEB');
    col++;

    types.forEach((type, index) => {
      const fillHex = PASTEL_FILLS[index % PASTEL_FILLS.length];
      const label = String(type.label ?? '').toUpperCase();
      header(ws.getCell(r, col), `${label} QTY`, fillHex);
      col++;
      header(ws.getCell(r, col), `${label} TOTAL`, fillHex);
      col++;
    });
    header(ws.getCell(r, col), 'REMARKS', 'FCE5CD');
    col++;
    header(ws.getCell(r, col), 'TOTAL', '93C47D', { bold: true, size: 14, color: DARK_FONT });
    col++;
    header(ws.getCell(r, col), 'STATUS', 'B6D7A8');
    col++;

    (viewData.rows || []).forEach((row) => {
      r++;
      col = 1;

      const userCell = ws.getCell(r, col);
      userCell.value = row.username;
      styleCell(userCell, { border: thinBorder, align: { horizontal: 'left', vertical: 'middle' } });
      col++;

      (row.rates || []).forEach((rate) => {
        const qtyCell = ws.getCell(r, col);
        qtyCell.value = rate.qty || 0;
        styleCell(qtyCell, { border: thinBorder, align: center, numFmt: '0' });
        col++;

        const totalCell = ws.getCell(r, col);
        if (rate.boxTotal === null || rate.boxTotal === undefined) {
          if ((rate.qty || 0) > 0) totalCell.value = 'TBA';
          styleCell(totalCell, { border: thinBorder, align: center });
        } else {
          totalCell.value = rate.boxTotal;
          styleCell(totalCell, { border: thinBorder, align: center, numFmt: '#,##0.00' });
        }
        col++;
      });

      const remarksCell = ws.getCell(r, col);
      remarksCell.value = row.remarks;
      styleCell(remarksCell, { border: thinBorder, align: center });
      col++;

      const totalCell = ws.getCell(r, col);
      totalCell.value = row.total;
      styleCell(totalCell, { border: thinBorder, align: center, numFmt: '#,##0.00', font: { bold: true, size: 12, color: DARK_FONT } });
      col++;

      const statusFill = STATUS_FILLS[row.status] || UNKNOWN_STATUS_FILL;
      const statusCell = ws.getCell(r, col);
      statusCell.value = row.status;
      styleCell(statusCell, { border: thinBorder, align: center, fill: fillRgb(statusFill), font: { color: DARK_FONT } });
      col++;
    });

    // Final TOTALS row, values from viewData.totals so it matches the app exactly.
    r++;
    col = 1;
    const labelCell = ws.getCell(r, col);
    labelCell.value = 'TOTALS';
    styleCell(labelCell, { border: thinBorder, align: { horizontal: 'left', vertical: 'middle' }, font: { bold: true, color: DARK_FONT } });
    col++;

    types.forEach((type) => {
      const t = viewData.totals.byType[type.id] || { qty: 0, boxTotal: 0 };
      const qtyCell = ws.getCell(r, col);
      qtyCell.value = t.qty;
      styleCell(qtyCell, { border: thinBorder, align: center, numFmt: '0', font: { bold: true, color: DARK_FONT } });
      col++;
      const totalCell = ws.getCell(r, col);
      if (t.boxTotal === null || t.boxTotal === undefined) {
        styleCell(totalCell, { border: thinBorder, align: center, font: { bold: true, color: DARK_FONT } });
      } else {
        totalCell.value = t.boxTotal;
        styleCell(totalCell, { border: thinBorder, align: center, numFmt: '#,##0.00', font: { bold: true, color: DARK_FONT } });
      }
      col++;
    });
    styleCell(ws.getCell(r, col), { border: thinBorder, align: center, font: { bold: true, color: DARK_FONT } });
    col++;

    const grandCell = ws.getCell(r, col);
    grandCell.value = viewData.totals.grandTotal;
    styleCell(grandCell, { border: thinBorder, align: center, numFmt: '#,##0.00', font: { bold: true, color: DARK_FONT } });
    col++;

    const paidCount = (viewData.rows || []).filter((row) => row.status === 'Paid').length;
    const paidCell = ws.getCell(r, col);
    paidCell.value = `${paidCount} of ${viewData.totals.buyerCount} paid`;
    styleCell(paidCell, { border: thinBorder, align: center, font: { bold: true, color: DARK_FONT } });

    ws.freezePanes = `B${headerRow + 1}`;
    ws.pageSetup.orientation = 'landscape';
    ws.pageSetup.fitToPage = true;
    ws.pageSetup.fitToWidth = 1;
    ws.pageSetup.fitToHeight = 0;
  };

  /* ---------- Tab 2: "<Mon> Breakdown" ---------- */

  const buildBreakdownTab = (workbook, sheet, entries, helpers) => {
    const normalize = (helpers && helpers.normalizeUsername) || defaultNormalizeUsername;
    const rates = sheet.rates || {};
    const codes = [...(sheet.parcelCodes || [])].sort();

    const ws = workbook.addWorksheet(sanitizeTabName(`${tabMonth(sheet)} Breakdown`));
    ws.getColumn(1).width = 50; // photo frame
    ws.getColumn(2).width = 20; // claimer
    ws.getColumn(3).width = 48; // items
    ws.getColumn(4).width = 8;  // qty
    ws.getColumn(5).width = 14; // ISF total

    ws.pageSetup.orientation = 'landscape';
    ws.pageSetup.fitToPage = true;
    ws.pageSetup.fitToWidth = 1;
    ws.pageSetup.fitToHeight = 0;

    const thinBorder = borderThin();
    const headerCell = (cell, value) => {
      cell.value = value;
      styleCell(cell, { border: thinBorder, align: center, fill: fillRgb('CFE2F3'), font: { bold: true, color: DARK_FONT } });
    };

    let r = 1;

    codes.forEach((code) => {
      mergeRange(ws, r, 1, r, 5, {
        value: String(code),
        style: {
          font: { bold: true, size: 20, color: { argb: argb('FFFFFFFF') } },
          fill: fillRgb('4A86E8'),
          align: center,
        },
      });
      r++;

      headerCell(ws.getCell(r, 1), '');
      headerCell(ws.getCell(r, 2), 'CLAIMER');
      headerCell(ws.getCell(r, 3), 'ITEMS');
      headerCell(ws.getCell(r, 4), 'QTY');
      headerCell(ws.getCell(r, 5), 'ISF TOTAL');
      r++;

      const dataStart = r;
      const parcelEntries = (entries || []).filter(
        (e) => e.paymentStatus !== 'Cancelled' && e.orderCode === code,
      );
      const groups = new Map();
      parcelEntries.forEach((e) => {
        const key = normalize(e.username);
        let group = groups.get(key);
        if (!group) { group = { username: e.username, items: [] }; groups.set(key, group); }
        (e.items || []).forEach((item) => group.items.push(item));
      });

      let blockRows = 0;
      [...groups.keys()].sort().forEach((key) => {
        const group = groups.get(key);
        const claimerStart = r;
        group.items.forEach((item) => {
          const qty = Number(item.qty) || 0;
          const parts = [];
          if (item.name) parts.push(String(item.name));
          if (item.description) parts.push(`(${String(item.description)})`);
          if (qty > 1) parts.push(`× ${qty}`);
          const itemCell = ws.getCell(r, 3);
          itemCell.value = parts.join(' ');
          styleCell(itemCell, { border: thinBorder, align: { horizontal: 'left', vertical: 'top' }, wrapText: true });
          r++;
          blockRows++;
        });
        const claimerEnd = r - 1;

        mergeRange(ws, claimerStart, 2, claimerEnd, 2, {
          value: group.username,
          style: { align: { horizontal: 'center', vertical: 'middle' } },
        });
        borderRange(ws, claimerStart, 2, claimerEnd, 2, thinBorder);

        const claimerQty = group.items.reduce((sum, item) => sum + (Number(item.qty) || 0), 0);
        mergeRange(ws, claimerStart, 4, claimerEnd, 4, {
          value: claimerQty,
          style: { align: center, numFmt: '0' },
        });
        borderRange(ws, claimerStart, 4, claimerEnd, 4, thinBorder);

        let isfTotal = 0;
        let hasUnrated = false;
        group.items.forEach((item) => {
          const rate = rates[item.isfType];
          if (typeof rate === 'number') isfTotal += (Number(item.qty) || 0) * rate;
          else hasUnrated = true;
        });
        mergeRange(ws, claimerStart, 5, claimerEnd, 5, {
          value: hasUnrated ? 'TBA' : isfTotal,
          style: { align: center, numFmt: hasUnrated ? undefined : '#,##0.00' },
        });
        borderRange(ws, claimerStart, 5, claimerEnd, 5, thinBorder);
      });

      /* Pad short parcels so the photo frame has room for a dropped photo. */
      while (blockRows < MIN_BLOCK_ROWS) {
        for (let col = 2; col <= 5; col++) styleCell(ws.getCell(r, col), { border: thinBorder });
        ws.getRow(r).height = DATA_ROW_HEIGHT;
        r++;
        blockRows++;
      }

      for (let rr = dataStart; rr < r; rr++) ws.getRow(rr).height = DATA_ROW_HEIGHT;

      /* Empty photo frame: one big merged cell over all the block's data rows,
         with a thick outline and a placeholder hint. */
      mergeRange(ws, dataStart, 1, r - 1, 1, {
        value: `Drop photos for ${code} here`,
        style: {
          fill: fillRgb('F8FAFF'),
          align: { horizontal: 'center', vertical: 'top' },
          font: { italic: true, color: { argb: argb('808080') } },
        },
      });
      borderRange(ws, dataStart, 1, r - 1, 1, borderMedium('4A86E8'));

      /* Photo frame geometry (pixels): column 1 is 50 wide → frameColPx = 50×7 = 350,
         frameW = Math.round(50×7 + 5) = 355, frameH = number of data rows in the block
         (r − dataStart) × DATA_ROW_HEIGHT pt converted to px (× 96/72). The photo is
         centered inside a 10 px padded inner box, scaled to fit but never enlarged past
         1.5× its natural size, then anchored with ExcelJS native EMU anchors
         (9525 EMU per pixel) at the frame's top-left cell. */
      const photo = helpers && helpers.photos && helpers.photos[code];
      if (photo && photo.buffer && photo.width > 0 && photo.height > 0) {
        ws.getCell(dataStart, 1).value = ''; // clear the placeholder, keep fill, border and size
        const EMU = 9525;
        const frameW = Math.round(50 * 7 + 5);
        const rowPx = DATA_ROW_HEIGHT * 96 / 72;
        const frameH = (r - dataStart) * rowPx;
        const pad = 10;
        const availW = frameW - 2 * pad;
        const availH = frameH - 2 * pad;
        let scale = Math.min(availW / photo.width, availH / photo.height);
        if (scale > 1.5) scale = 1.5;
        const drawW = photo.width * scale;
        const drawH = photo.height * scale;
        const leftPx = (frameW - drawW) / 2;
        const topPx = (frameH - drawH) / 2;
        const imageId = workbook.addImage({ buffer: photo.buffer, extension: photo.extension });
        ws.addImage(imageId, {
          tl: {
            nativeCol: 0,
            nativeColOff: Math.round(leftPx * EMU),
            nativeRow: (dataStart - 1) + Math.floor(topPx / rowPx),
            nativeRowOff: Math.round((topPx % rowPx) * EMU),
          },
          ext: { width: drawW, height: drawH },
          editAs: 'oneCell',
        });
      }

      r++; // blank row between blocks
    });

    const hasOverride = Object.values(sheet.rows || {}).some(
      (row) => row.qtyOverrides && Object.keys(row.qtyOverrides).length > 0,
    );
    if (hasOverride) {
      mergeRange(ws, r, 1, r, 5, {
        value: 'Note: some quantities on the Total tab were manually overridden; this tab shows the original order quantities.',
        style: {
          font: { italic: true, size: 9, color: { argb: argb('6B6B6B') } },
          align: { horizontal: 'left', vertical: 'top' },
        },
      });
    }
  };

  /* ---------- Public ---------- */

  const buildWorkbook = (ExcelJS, sheet, viewData, entries, helpers) => {
    if (!ExcelJS || typeof ExcelJS.Workbook !== 'function') {
      throw new Error('ExcelJS is required');
    }
    const workbook = new ExcelJS.Workbook();
    buildTotalTab(workbook, sheet, viewData);
    buildBreakdownTab(workbook, sheet, entries, helpers);
    return workbook;
  };

  return { buildWorkbook };
})();
