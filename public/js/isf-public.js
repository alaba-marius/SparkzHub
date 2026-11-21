/* Sparkz Hub — public, read-only ISF share page.
   Standalone shell: no session, no main.js, no data.js. Fetches one sheet's
   allowlisted JSON from /api/public/isf/<token> and renders the Total and
   Breakdown tabs exactly like the ISF page's export. textContent only — no
   user data ever reaches innerHTML. */
(() => {
  'use strict';

  const pathname = window.location.pathname;
  const prefix = '/isf/';
  if (!pathname.startsWith(prefix)) { showError(); return; }
  const token = pathname.slice(prefix.length).split('/')[0];
  if (!token) { showError(); return; }

  const getEl = (id) => document.getElementById(id);

  const app = getEl('isfPublicApp');
  const skeleton = getEl('isfPublicSkeleton');
  const errorCard = getEl('isfPublicError');
  const infoStrip = getEl('isfPublicInfo');
  const searchInput = getEl('isfPublicSearch');
  const searchClear = getEl('isfPublicSearchClear');
  const tabsBar = getEl('isfPublicTabs');
  const totalPanel = getEl('isfPublicTotal');
  const breakdownPanel = getEl('isfPublicBreakdown');
  const totalThead = getEl('isfPublicTotalThead');
  const totalRows = getEl('isfPublicTotalRows');
  const totalTfoot = getEl('isfPublicTotalTfoot');
  const totalPhone = getEl('isfPublicTotalPhone');
  const breakdownDesktop = getEl('isfPublicBreakdownDesktop');
  const breakdownPhone = getEl('isfPublicBreakdownPhone');
  const totalEmpty = getEl('isfPublicTotalEmpty');
  const breakdownEmpty = getEl('isfPublicBreakdownEmpty');
  const totalNoMatches = getEl('isfPublicTotalNoMatches');
  const breakdownNoMatches = getEl('isfPublicBreakdownNoMatches');
  const totalBand = getEl('isfPublicTotalBand');

  const LONG_MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const PASTEL_FILLS = ['#EAD1DC', '#D9D2E9', '#FCE5CD', '#D0E0E3', '#FFF2CC'];
  const CURRENCY = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2 });

  let sheet = null;
  let search = '';
  let typeLabelById = {};

  /* ---------- small DOM helpers ---------- */

  const el = (tag, cls) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  };

  const money = (value) => value === null ? '—' : CURRENCY.format(value);

  const dueText = (dop) => {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dop ?? ''));
    if (!parts) return null;
    const y = Number(parts[1]);
    const m = Number(parts[2]);
    const d = Number(parts[3]);
    const date = new Date(Date.UTC(y, m - 1, d));
    if (
      !Number.isFinite(date.getTime()) ||
      date.getUTCFullYear() !== y ||
      date.getUTCMonth() + 1 !== m ||
      date.getUTCDate() !== d
    ) {
      return null;
    }
    return `${LONG_MONTHS[m - 1].toUpperCase()} ${d}, ${y}, 11:59 pm`;
  };

  const formatManila = (iso) => {
    try {
      return new Date(iso).toLocaleString('en-PH', {
        timeZone: 'Asia/Manila',
        month: 'short', day: 'numeric', year: 'numeric',
        hour: 'numeric', minute: '2-digit',
      });
    } catch { return String(iso ?? ''); }
  };

  const statusBadge = (status) => {
    const span = el('span', 'isf-public-status-badge');
    span.textContent = String(status || 'Pending');
    const key = String(status || '').toLowerCase();
    if (key === 'paid') span.classList.add('isf-public-status-paid');
    else if (key === 'pending') span.classList.add('isf-public-status-pending');
    else if (key === 'ocsent') span.classList.add('isf-public-status-oc');
    return span;
  };

  /* ---------- error / app shell ---------- */

  const showError = () => {
    if (!skeleton || !errorCard) return;
    skeleton.classList.add('d-none');
    errorCard.classList.remove('d-none');
    document.title = 'ISF sheet · Sparkz Hub';
  };

  const showApp = () => {
    if (!app || !skeleton) return;
    skeleton.classList.add('d-none');
    app.classList.remove('d-none');
  };

  /* ---------- info strip ---------- */

  const renderInfo = () => {
    infoStrip.innerHTML = '';
    const frag = document.createDocumentFragment();

    /* Each section is its own labelled chip; chips wrap, payment lines keep
       their line breaks. textContent only — no user data reaches innerHTML. */
    const chip = (label, lines) => {
      const c = el('span', 'isf-public-chip');
      const lab = el('strong');
      lab.textContent = label;
      c.appendChild(lab);
      c.appendChild(document.createTextNode(' '));
      (lines || []).forEach((line, i) => {
        if (i) c.appendChild(document.createElement('br'));
        c.appendChild(document.createTextNode(String(line)));
      });
      return c;
    };

    if (sheet.dueText) frag.appendChild(chip('Pay until', [sheet.dueText]));

    const methods = (sheet.payment && sheet.payment.methods) || [];
    const instructions = sheet.payment && sheet.payment.instructions;
    const payLines = [];
    methods.forEach((m) => {
      payLines.push(`${m.name || ''} — ${m.accountName || ''} — ${m.accountNumber || ''}`);
    });
    if (instructions) {
      String(instructions).split(/\r?\n/).forEach((line) => {
        const t = line.trim();
        if (t) payLines.push(t);
      });
    }
    if (payLines.length) frag.appendChild(chip('Payment', payLines));

    if (sheet.note) frag.appendChild(chip('Note', [String(sheet.note)]));

    if (sheet.generatedAt) frag.appendChild(chip('As of', [formatManila(sheet.generatedAt)]));

    infoStrip.appendChild(frag);
  };

  /* ---------- tabs / search ---------- */

  const tabNameFromHash = () => location.hash === '#isfPublicBreakdown' ? 'breakdown' : 'total';

  const setActiveTab = () => {
    const want = tabNameFromHash();
    tabsBar?.querySelectorAll('a').forEach((link) => {
      link.classList.toggle('active', link.hash === location.hash);
    });
    totalPanel.classList.toggle('d-none', want !== 'total');
    breakdownPanel.classList.toggle('d-none', want !== 'breakdown');
    if (want === 'total') renderTotal(); else renderBreakdown();
  };

  if (tabsBar) {
    tabsBar.addEventListener('click', (event) => {
      const link = event.target.closest('a');
      if (!link || !link.hash) return;
      event.preventDefault();
      try { history.pushState(null, '', link.hash); } catch { location.hash = link.hash; }
      setActiveTab();
    });
  }

  window.addEventListener('popstate', setActiveTab);

  const setSearch = (value) => {
    search = String(value ?? '').toLowerCase().trim();
    if (searchClear) searchClear.classList.toggle('d-none', !search);
    setActiveTab();
  };

  if (searchInput) {
    searchInput.addEventListener('input', () => setSearch(searchInput.value));
  }
  if (searchInput && searchClear) {
    searchClear.addEventListener('click', () => { searchInput.value = ''; setSearch(''); });
  }

  /* ---------- Total tab ---------- */

  const renderTotal = () => {
    const types = (sheet && sheet.types) || [];
    const allRows = (sheet && sheet.rows) || [];
    const totals = (sheet && sheet.totals) || {};
    const visible = allRows.filter((row) => row.username.toLowerCase().includes(search));

    totalThead.innerHTML = '';
    totalRows.innerHTML = '';
    totalTfoot.innerHTML = '';
    totalPhone.innerHTML = '';
    totalBand.textContent = String(sheet.title || 'ISF SHEET').toUpperCase();

    totalEmpty.classList.toggle('d-none', allRows.length > 0);
    totalNoMatches.classList.toggle('d-none', !search || visible.length > 0);

    const trHead = document.createElement('tr');
    const thUser = el('th'); thUser.scope = 'col'; thUser.className = 'text-start fw-semibold'; thUser.textContent = 'USERNAME'; trHead.appendChild(thUser);
    types.forEach((type, i) => {
      const fill = PASTEL_FILLS[i % PASTEL_FILLS.length];
      const thQty = el('th'); thQty.scope = 'col'; thQty.className = 'text-end fw-semibold';
      thQty.textContent = `${String(type.label || '').toUpperCase()} QTY`; thQty.style.backgroundColor = fill; trHead.appendChild(thQty);
      const thTot = el('th'); thTot.scope = 'col'; thTot.className = 'text-end fw-semibold';
      thTot.textContent = `${String(type.label || '').toUpperCase()} TOTAL`; thTot.style.backgroundColor = fill; trHead.appendChild(thTot);
    });
    const thRemarks = el('th'); thRemarks.scope = 'col'; thRemarks.className = 'text-start fw-semibold';
    thRemarks.textContent = 'REMARKS'; thRemarks.style.backgroundColor = '#FCE5CD'; trHead.appendChild(thRemarks);
    const thGrand = el('th'); thGrand.scope = 'col'; thGrand.className = 'text-end fw-semibold';
    thGrand.textContent = 'TOTAL'; thGrand.style.backgroundColor = '#93C47D'; trHead.appendChild(thGrand);
    const thStatus = el('th'); thStatus.scope = 'col'; thStatus.className = 'text-center fw-semibold';
    thStatus.textContent = 'STATUS'; thStatus.style.backgroundColor = '#B6D7A8'; trHead.appendChild(thStatus);
    totalThead.appendChild(trHead);

    visible.forEach((row) => {
      const tr = document.createElement('tr');
      if (search) tr.classList.add('isf-public-search-match');

      const tdUser = el('td'); tdUser.className = 'text-start fw-semibold'; tdUser.textContent = row.username; tr.appendChild(tdUser);

      row.perType.forEach((rate) => {
        const tdQty = el('td'); tdQty.className = 'text-end'; tdQty.textContent = String(rate.qty); tr.appendChild(tdQty);
        const tdTot = el('td'); tdTot.className = 'text-end';
        tdTot.textContent = rate.total === null ? (rate.qty > 0 ? 'TBA' : '—') : money(rate.total);
        tr.appendChild(tdTot);
      });

      const tdRemarks = el('td'); tdRemarks.textContent = row.remarks || '—'; tr.appendChild(tdRemarks);

      const tdGrand = el('td'); tdGrand.className = 'text-end fw-semibold'; tdGrand.textContent = money(row.total); tr.appendChild(tdGrand);

      const tdStatus = el('td'); tdStatus.className = 'text-center'; tdStatus.appendChild(statusBadge(row.status)); tr.appendChild(tdStatus);

      totalRows.appendChild(tr);
    });

    const trFoot = document.createElement('tr');
    const tdLabel = el('td'); tdLabel.className = 'text-start fw-semibold'; tdLabel.textContent = 'TOTALS'; trFoot.appendChild(tdLabel);
    types.forEach((type) => {
      const t = totals.byType && totals.byType[type.id];
      const tdQty = el('td'); tdQty.className = 'text-end'; tdQty.textContent = t ? String(t.qty) : '0'; trFoot.appendChild(tdQty);
      const tdTot = el('td'); tdTot.className = 'text-end fw-semibold';
      tdTot.textContent = t && t.total !== null ? money(t.total) : '—'; trFoot.appendChild(tdTot);
    });
    trFoot.appendChild(el('td')); // remarks column, empty
    const tdGrandFoot = el('td'); tdGrandFoot.className = 'text-end fw-semibold'; tdGrandFoot.textContent = money(totals.total); trFoot.appendChild(tdGrandFoot);
    const tdStatusFoot = el('td'); tdStatusFoot.className = 'text-center'; tdStatusFoot.textContent = `${totals.paidCount ?? 0} of ${totals.count ?? 0} paid`; trFoot.appendChild(tdStatusFoot);
    totalTfoot.appendChild(trFoot);

    // Phone layout: one card per buyer.
    visible.forEach((row) => {
      const card = el('div', 'isf-public-card');

      const head = el('div', 'd-flex justify-content-between align-items-start mb-1');
      const name = el('div', 'fw-semibold'); name.textContent = row.username;
      head.appendChild(name); head.appendChild(statusBadge(row.status)); card.appendChild(head);

      const total = el('div', 'isf-public-buyer-total'); total.textContent = money(row.total); card.appendChild(total);

      const chips = el('div', 'd-flex flex-wrap gap-1 mb-1');
      row.perType.forEach((rate) => {
        const chip = el('span', 'isf-public-type-chip');
        const label = String(typeLabelById[rate.type] || rate.type).toUpperCase();
        chip.textContent = `${label} ×${rate.qty}`;
        if (rate.total === null) chip.textContent += rate.qty > 0 ? ' · TBA' : ' · —';
        else chip.textContent += ` · ${money(rate.total)}`;
        chips.appendChild(chip);
      });
      card.appendChild(chips);

      if (row.remarks) {
        const rem = el('div', 'text-muted small'); rem.textContent = `Remarks: ${row.remarks}`; card.appendChild(rem);
      }

      totalPhone.appendChild(card);
    });

    const tcard = el('div', 'isf-public-card isf-public-totals-card');
    const tbody = el('div', 'd-flex justify-content-between align-items-start mb-1');
    const tlabel = el('div', 'fw-semibold'); tlabel.textContent = 'TOTALS';
    const tpaid = el('div'); tpaid.textContent = `${totals.paidCount ?? 0} of ${totals.count ?? 0} paid`;
    tbody.appendChild(tlabel); tbody.appendChild(tpaid); tcard.appendChild(tbody);
    const tgrand = el('div', 'isf-public-buyer-total'); tgrand.textContent = money(totals.total); tcard.appendChild(tgrand);
    totalPhone.appendChild(tcard);
  };

  /* ---------- Breakdown tab ---------- */

  const renderBreakdown = () => {
    const parcels = (sheet && sheet.parcels) || [];
    breakdownDesktop.innerHTML = '';
    breakdownPhone.innerHTML = '';
    breakdownEmpty.classList.toggle('d-none', parcels.length > 0);
    const anyParcelMatches = parcels.some((p) => p.claimers.some((c) => c.username.toLowerCase().includes(search)));
    breakdownNoMatches.classList.toggle('d-none', !search || anyParcelMatches);

    parcels.forEach((parcel) => {
      const visible = parcel.claimers.filter((c) => c.username.toLowerCase().includes(search));
      if (!visible.length) return;

      /* Desktop: full-width blue parcel banner, then the photo frame (~200px)
         beside the claimer table. Claimer / Qty / ISF Total cells span each
         claimer's item rows. */
      const block = el('div', 'isf-public-breakdown-block');
      const banner = el('div', 'isf-public-banner');
      banner.textContent = parcel.code;
      block.appendChild(banner);

      const rowWrap = el('div', 'isf-public-breakdown-row');

      const photoSide = el('div', 'isf-public-photo-side');
      const frame = el('div', 'isf-public-photo-frame');
      if (parcel.hasPhoto) {
        const img = document.createElement('img');
        img.src = `/api/public/isf/${encodeURIComponent(token)}/photo/${encodeURIComponent(parcel.code)}`;
        img.alt = `Photo for ${parcel.code}`;
        img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block';
        frame.appendChild(img);
      } else {
        frame.classList.add('isf-public-photo-empty');
        frame.textContent = 'No photo yet';
      }
      photoSide.appendChild(frame);
      rowWrap.appendChild(photoSide);

      const table = document.createElement('table');
      table.className = 'table table-sz isf-public-breakdown-table';

      /* One fixed column layout for every parcel: headers and cells share the
         colgroup widths, so columns line up within a parcel and across parcels. */
      const colgroup = document.createElement('colgroup');
      [20, 44, 10, 26].forEach((pct) => {
        const col = document.createElement('col');
        col.style.width = `${pct}%`;
        colgroup.appendChild(col);
      });
      table.appendChild(colgroup);

      const thead = document.createElement('thead');
      const trHead = document.createElement('tr');
      ['Claimer', 'Items', 'Qty', 'ISF Total'].forEach((text, i) => {
        const th = el('th');
        th.scope = 'col';
        th.className = i < 2 ? 'text-start' : 'text-end';
        th.textContent = text;
        trHead.appendChild(th);
      });
      thead.appendChild(trHead);
      table.appendChild(thead);

      const tbody = document.createElement('tbody');
      visible.forEach((claimer) => {
        /* One row per claimer: item names stack inside the Items cell, Qty and
           ISF Total sit on the same row. User data goes into text nodes only. */
        const tr = document.createElement('tr');

        const tdClaimer = el('td');
        tdClaimer.className = 'text-start fw-semibold';
        tdClaimer.textContent = claimer.username;
        tr.appendChild(tdClaimer);

        const tdItem = el('td');
        tdItem.className = 'text-start';
        const itemLines = document.createElement('div');
        claimer.items.forEach((itemName, i) => {
          if (i) itemLines.appendChild(document.createElement('br'));
          itemLines.appendChild(document.createTextNode(String(itemName)));
        });
        tdItem.appendChild(itemLines);
        tr.appendChild(tdItem);

        const tdQty = el('td');
        tdQty.className = 'text-end';
        tdQty.textContent = String(claimer.qty);
        tr.appendChild(tdQty);

        const tdTot = el('td');
        tdTot.className = 'text-end';
        tdTot.textContent = claimer.isfTotal === null ? 'TBA' : money(claimer.isfTotal);
        tr.appendChild(tdTot);

        if (search) tr.classList.add('isf-public-search-match');
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      rowWrap.appendChild(table);
      block.appendChild(rowWrap);
      breakdownDesktop.appendChild(block);
    });

    // Phone layout: one card per parcel. Photo goes above the table.
    parcels.forEach((parcel) => {
      const visible = parcel.claimers.filter((c) => c.username.toLowerCase().includes(search));
      if (!visible.length) return;

      const card = el('div', 'isf-public-card');
      const banner = el('div', 'isf-public-card-banner'); banner.textContent = parcel.code; card.appendChild(banner);

      const frame = el('div', 'isf-public-photo-frame');
      if (parcel.hasPhoto) {
        const img = document.createElement('img');
        img.src = `/api/public/isf/${encodeURIComponent(token)}/photo/${encodeURIComponent(parcel.code)}`;
        img.alt = `Photo for ${parcel.code}`;
        frame.appendChild(img);
      } else {
        const empty = el('div', 'isf-public-photo-empty'); empty.textContent = 'No photo yet'; frame.appendChild(empty);
      }
      card.appendChild(frame);

      visible.forEach((claimer) => {
        const block = el('div', 'isf-public-claimer');
        const name = el('div', 'isf-public-claimer-name'); name.textContent = claimer.username; block.appendChild(name);
        claimer.items.forEach((itemName) => {
          const line = el('div', 'isf-public-claimer-item'); line.textContent = itemName; block.appendChild(line);
        });
        const qtyLine = el('div', 'isf-public-claimer-qty'); qtyLine.textContent = `Qty: ${claimer.qty}`; block.appendChild(qtyLine);
        const totLine = el('div', 'isf-public-claimer-total' + (claimer.isfTotal === null ? ' tba' : ''));
        totLine.textContent = claimer.isfTotal === null ? 'ISF Total: TBA' : `ISF Total: ${money(claimer.isfTotal)}`;
        block.appendChild(totLine);
        card.appendChild(block);
      });

      breakdownPhone.appendChild(card);
    });
  };

  /* ---------- load ---------- */

  const render = () => {
    setActiveTab();
  };

  const loadSheet = async () => {
    try {
      const response = await fetch(`/api/public/isf/${encodeURIComponent(token)}`);
      if (response.status === 404 || response.status === 429) { showError(); return; }
      if (!response.ok) { showError(); return; }
      sheet = await response.json();
    } catch { showError(); return; }

    typeLabelById = {};
    (sheet.types || []).forEach((type) => { typeLabelById[type.id] = type.label; });

    document.title = `${String(sheet.title || 'ISF sheet')} · Sparkz Hub`;
    showApp();
    renderInfo();
    render();
  };

  loadSheet();
})();
