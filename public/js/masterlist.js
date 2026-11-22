/* Sparkz Hub — Masterlist page */

/* Normalise an order code to its group (the part before the first dash). */
function groupOfCode(code) {
  return String(code).split('-')[0].toUpperCase();
}

/* Every known group: groups of existing parcels plus configured prefixes,
   newest round first (groups without batches fall back to alphabetical). */
function batchGroups() {
  const groups = new Set();
  SparkzStore.getBatches().forEach((b) => {
    const g = groupOfCode(b.code);
    if (g) groups.add(g);
  });
  SparkzStore.getPrefixes().forEach((p) => {
    const g = groupOfCode(p.prefix);
    if (g) groups.add(g);
  });
  const rank = new Map();
  SparkzStore.getBatches().forEach((b, i) => rank.set(groupOfCode(b.code), i));
  return [...groups].sort((a, b) => {
    const ra = rank.has(a) ? rank.get(a) : -1;
    const rb = rank.has(b) ? rank.get(b) : -1;
    return rb - ra || a.localeCompare(b);
  });
}

/* batchGroups() names groups that have nothing to show (a prefix with no
   parcels, or a group whose parcels are all archived and hidden). Rendering
   skips those: a group gets a section only when it has visible batches.
   Newest group first; parcels inside a group sort by code. */
function groupSections(batches, groupOrder) {
  const byGroup = new Map();
  batches.forEach((batch) => {
    const g = groupOfCode(batch.code);
    if (!byGroup.has(g)) byGroup.set(g, []);
    byGroup.get(g).push(batch);
  });
  return groupOrder
    .map((group) => {
      const groupBatches = byGroup.get(group);
      if (!groupBatches || !groupBatches.length) return null;
      return {
        group,
        batches: [...groupBatches].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0)),
      };
    })
    .filter(Boolean);
}

document.addEventListener('DOMContentLoaded', async () => {
  const { formatPeso, escapeHtml, paymentBadge, parcelBadge, fillSelect, showToast, showConfirm, renderConfirmation, ProductEditor, formatDate, memberPillHtml } = Sparkz;

  const el = {
    paidAmount: document.getElementById('paidAmount'),
    paidBuyers: document.getElementById('paidBuyers'),
    unpaidAmount: document.getElementById('unpaidAmount'),
    unpaidBuyers: document.getElementById('unpaidBuyers'),
    readyCount: document.getElementById('readyCount'),
    cardNextDop: document.getElementById('cardNextDop'),
    nextDopValue: document.getElementById('nextDopValue'),
    nextDopCaption: document.getElementById('nextDopCaption'),
    search: document.getElementById('searchInput'),
    batchFilter: document.getElementById('batchFilter'),
    paymentFilter: document.getElementById('paymentFilter'),
    parcelFilter: document.getElementById('parcelFilter'),
    resultMeta: document.getElementById('resultMeta'),
    list: document.getElementById('batchList'),
    empty: document.getElementById('emptyState'),
    showArchived: document.getElementById('showArchived'),
    archivedCount: document.getElementById('archivedCount'),
  };

  const content = document.getElementById('masterlistContent');
  const skeleton = document.getElementById('masterlistSkeleton');
  const errorEl = document.getElementById('masterlistError');
  const retryBtn = document.getElementById('masterlistRetry');

  const SKELETON = `
    <div class="row g-3 mb-4">
      <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-summary" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
      <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-summary" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
      <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-summary" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
      <div class="col-12 col-md-6 col-lg-3"><div class="sk sk-summary" style="padding:1rem 1.25rem;"><div class="sk" style="width:45%;height:10px;margin-bottom:0.25rem;"></div><div class="sk" style="width:70%;height:24px;"></div></div></div>
    </div>
    <section class="card-soft filter-bar mb-4 sk-filter" style="min-height:160px;">
      <div class="sk" style="height:40px;width:60%;"></div>
      <div class="sk" style="height:40px;width:100%;margin-top:0.5rem;"></div>
      <div class="sk" style="height:40px;width:100%;margin-top:0.5rem;"></div>
    </section>
    <div class="sk-card sk-card" style="min-height:260px;margin-bottom:1rem;">
      <div class="sk-header" style="display:flex;align-items:center;gap:0.5rem;padding:0.75rem 1rem;">
        <div class="sk" style="width:24px;height:24px;"></div>
        <div class="sk" style="width:44px;height:44px;border-radius:8px;"></div>
        <div style="flex:1;min-width:0;">
          <div class="sk" style="width:110px;height:14px;"></div>
          <div class="sk" style="width:170px;height:12px;margin-top:0.25rem;"></div>
        </div>
        <div class="sk" style="width:170px;height:36px;"></div>
        <div class="sk" style="width:110px;height:36px;border-radius:6px;"></div>
      </div>
      <div style="padding:0 1rem;">
        <div class="sk-buyer-row" style="height:48px;margin:0.5rem 0;display:flex;align-items:center;gap:0.5rem;">
          <div class="sk" style="width:60px;height:14px;"></div>
          <div class="sk" style="width:24px;height:12px;margin-top:0.1rem;"></div>
          <div class="sk" style="flex:1;height:40px;border-radius:6px;"></div>
          <div class="sk" style="width:70px;height:24px;border-radius:4px;"></div>
          <div class="sk" style="width:70px;height:24px;border-radius:4px;"></div>
          <div class="sk" style="width:80px;height:24px;border-radius:4px;"></div>
        </div>
        <div class="sk-buyer-row" style="height:48px;margin:0.5rem 0;display:flex;align-items:center;gap:0.5rem;">
          <div class="sk" style="width:60px;height:14px;"></div>
          <div class="sk" style="width:24px;height:12px;margin-top:0.1rem;"></div>
          <div class="sk" style="flex:1;height:40px;border-radius:6px;"></div>
          <div class="sk" style="width:70px;height:24px;border-radius:4px;"></div>
          <div class="sk" style="width:70px;height:24px;border-radius:4px;"></div>
          <div class="sk" style="width:80px;height:24px;border-radius:4px;"></div>
        </div>
        <div class="sk-buyer-row" style="height:48px;margin:0.5rem 0;display:flex;align-items:center;gap:0.5rem;">
          <div class="sk" style="width:60px;height:14px;"></div>
          <div class="sk" style="width:24px;height:12px;margin-top:0.1rem;"></div>
          <div class="sk" style="flex:1;height:40px;border-radius:6px;"></div>
          <div class="sk" style="width:70px;height:24px;border-radius:4px;"></div>
          <div class="sk" style="width:70px;height:24px;border-radius:4px;"></div>
          <div class="sk" style="width:80px;height:24px;border-radius:4px;"></div>
        </div>
      </div>
    </div>
    <div class="sk-card sk-card" style="min-height:80px;">
      <div class="sk-header" style="display:flex;align-items:center;gap:0.5rem;padding:0.75rem 1rem;">
        <div class="sk" style="width:24px;height:24px;"></div>
        <div class="sk" style="width:44px;height:44px;border-radius:8px;"></div>
        <div style="flex:1;min-width:0;">
          <div class="sk" style="width:110px;height:14px;"></div>
          <div class="sk" style="width:170px;height:12px;margin-top:0.25rem;"></div>
        </div>
        <div class="sk" style="width:170px;height:36px;"></div>
        <div class="sk" style="width:110px;height:36px;border-radius:6px;"></div>
      </div>
    </div>
  `;

  const skel = Sparkz.skeletonLoader({
    container: skeleton,
    skeleton: SKELETON,
    onReady() {
      content.classList.remove('d-none');
      if (!sessionStorage.getItem('sz-motion-seen')) {
        content.classList.add('sz-animate-in');
        sessionStorage.setItem('sz-motion-seen', '1');
      }
      content.setAttribute('aria-busy', 'false');
    },
    onError() {
      errorEl.classList.remove('d-none');
      content.setAttribute('aria-busy', 'false');
    },
  });
  skel.start();

  retryBtn.addEventListener('click', () => {
    errorEl.classList.add('d-none');
    content.setAttribute('aria-busy', 'true');
    content.classList.remove('sz-animate-in');
    const r = Sparkz.skeletonLoader({
      container: skeleton,
      skeleton: SKELETON,
      onReady() {
        content.classList.remove('d-none');
        if (!sessionStorage.getItem('sz-motion-seen')) {
          content.classList.add('sz-animate-in');
          sessionStorage.setItem('sz-motion-seen', '1');
        }
        content.setAttribute('aria-busy', 'false');
        populateFilters();
        render();
      },
      onError() {
        errorEl.classList.remove('d-none');
        content.setAttribute('aria-busy', 'false');
      },
    });
    r.start();
    SparkzStore.reload().then(() => r.ready()).catch(() => r.fail());
  });

  let readyOk = false;
  try {
    await SparkzStore.ready;
    skel.ready();
    readyOk = true;
  } catch {
    skel.fail();
  }

  const collapsed = new Set();
  let firstRender = true;
  /* Remembered only for this page visit: defaults off, never persisted. */
  let showArchived = false;

  function updateArchivedCount() {
    const n = SparkzStore.getArchivedBatches().length;
    el.archivedCount.textContent = n ? (showArchived ? `${n} archived showing` : `${n} hidden`) : '';
  }

  const params = new URLSearchParams(window.location.search);
  let highlightId = params.get('highlight');
  const DISCORD_LINK = /^https:\/\/((ptb\.|canary\.)?discord(app)?\.com)\/channels\/(\d+|@me)\/\d+\/\d+\/?$/;

  function populateFilters() {
    const groups = batchGroups();
    const keep = el.batchFilter.value;
    fillSelect(el.batchFilter, groups, { placeholder: 'All order codes', selected: keep });
    fillSelect(el.paymentFilter, SparkzStore.PAYMENT_STATUSES, { placeholder: 'All payments', selected: el.paymentFilter.value });
    fillSelect(el.parcelFilter, SparkzStore.PARCEL_STATUSES, { placeholder: 'All parcels', selected: el.parcelFilter.value });
  }

  const filtersActive = () =>
    Boolean(el.search.value.trim() || el.batchFilter.value || el.paymentFilter.value || el.parcelFilter.value);

  /* Batch codes whose description matches the search text. Every buyer of such
     a parcel shows, not just the entries whose own fields match the text.
     Same normalisation as the search itself: lowercase, trimmed, leading @ stripped. */
  let descMatchedCodes = new Set();

  function matches(entry) {
    const q = el.search.value.trim().toLowerCase().replace(/^@/, '');
    if (el.batchFilter.value && groupOfCode(entry.orderCode) !== el.batchFilter.value) return false;
    if (el.paymentFilter.value && entry.paymentStatus !== el.paymentFilter.value) return false;
    if (el.parcelFilter.value && SparkzStore.getParcelStatus(entry) !== el.parcelFilter.value) return false;
    if (!q) return true;
    if (descMatchedCodes.has(entry.orderCode)) return true;
    return (
      entry.username.toLowerCase().includes(q) ||
      entry.orderCode.toLowerCase().includes(q) ||
      entry.items.some((i) => i.name.toLowerCase().includes(q))
    );
  }

  function renderSummary(entries) {
    const paid = entries.filter((e) => e.paymentStatus === 'Paid');
    const pending = entries.filter((e) => e.paymentStatus === 'Pending');
    const sum = (list) => list.reduce((s, e) => s + SparkzStore.entryTotalWithFee(e), 0);
    el.paidAmount.textContent = formatPeso(sum(paid));
    el.paidBuyers.textContent = `${paid.length} buyers paid`;
    el.unpaidAmount.textContent = formatPeso(sum(pending));
    el.unpaidBuyers.textContent = `${pending.length} buyers`;
    renderReadyCard();
    renderDopCard();
  }

  /* Cards 3 and 4 ignore filters: always computed from every parcel. */

  function renderReadyCard() {
    const unsheeted = new Set(SparkzStore.getUnsheetedParcels().map((b) => b.code));
    const entries = SparkzStore.getEntries();
    let ready = 0;
    (showArchived ? SparkzStore.getBatches() : SparkzStore.getActiveBatches()).forEach((batch) => {
      if (!unsheeted.has(batch.code)) return;
      const batchEntries = entries.filter(
        (e) => e.orderCode === batch.code && e.paymentStatus !== 'Cancelled',
      );
      if (batchEntries.length && batchEntries.every((e) => e.paymentStatus === 'Paid')) ready += 1;
    });
    el.readyCount.textContent = `${ready} ${ready === 1 ? 'parcel' : 'parcels'}`;
  }

  function localTodayIso() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  /* Whole calendar days between two YYYY-MM-DD dates, compared by local calendar day. */
  function dayDiff(dopIso, todayIso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dopIso));
    if (!m) return null;
    const t = todayIso.split('-').map(Number);
    const msPerDay = 864e5;
    return Math.round(
      (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(t[0], t[1] - 1, t[2])) /
        msPerDay,
    );
  }

  function formatDopShort(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso));
    if (!m) return '';
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).toLocaleDateString(
      'en-US',
      { month: 'short', day: 'numeric' },
    );
  }

  function renderDopCard() {
    const today = localTodayIso();
    let upcoming = null; // nearest deadline at or after today
    let closestPast = null; // nearest deadline already behind today
    (showArchived ? SparkzStore.getBatches() : SparkzStore.getActiveBatches()).forEach((batch) => {
      const dop = batch.dop;
      if (!dop) return;
      const hasPending = SparkzStore.getEntries().some(
        (e) => e.orderCode === batch.code && e.paymentStatus === 'Pending',
      );
      if (!hasPending) return;
      const days = dayDiff(dop, today);
      if (days === null) return;
      const candidate = { code: batch.code, dop, days };
      if (days >= 0) {
        if (upcoming === null || days < upcoming.days) upcoming = candidate;
      } else if (closestPast === null || days > closestPast.days) {
        closestPast = candidate;
      }
    });
    const best = upcoming || closestPast;
    if (!best) {
      el.nextDopValue.textContent = '—';
      el.nextDopCaption.textContent = 'No deadline set';
      el.cardNextDop.classList.remove('is-overdue');
      el.nextDopValue.style.color = '';
      return;
    }
    const label =
      best.days < 0
        ? `${Math.abs(best.days)} days ago`
        : best.days === 0
          ? 'today'
          : best.days === 1
            ? 'tomorrow'
            : `${best.days} days left`;
    el.nextDopCaption.textContent = `${escapeHtml(best.code)} · ${label}`;
    if (best.days < 0) {
      el.nextDopValue.textContent = 'Overdue';
      el.nextDopValue.style.color = 'var(--sz-overdue)';
      el.cardNextDop.classList.add('is-overdue');
    } else {
      el.nextDopValue.textContent = formatDopShort(best.dop);
      el.nextDopValue.style.color = '';
      el.cardNextDop.classList.remove('is-overdue');
    }
  }

  function buyerRow(entry) {
    const total = SparkzStore.entryTotalWithFee(entry);
    const entryFee = SparkzStore.getEntryFee(entry);
    const count = SparkzStore.itemCount(entry);
    const name = escapeHtml(entry.username);
    const isfTypes = SparkzStore.getIsfTypes();
    const products = entry.items.map((i) => {
      const type = isfTypes.find((t) => t.id === i.isfType);
      const tag = i.isfType && i.isfType !== 'pc'
        ? `<span class="other-tag" title="${escapeHtml(type ? type.label : i.isfType)}">${escapeHtml(type ? type.label : i.isfType)}</span>`
        : '';
      const member = SparkzStore.memberForItem(i.name);
      const nameHtml = member ? memberPillHtml(member, i.name) : escapeHtml(i.name);
      return `
      <li>
        <span class="p-name">${nameHtml}${i.description ? `<span class="p-desc">${escapeHtml(i.description)}</span>` : ''}${tag}</span>
        <span class="p-qty">× ${i.qty}</span>
        <span class="p-price">${formatPeso(i.qty * i.price)}</span>
      </li>`;
    }).join('');

    return `
      <article class="buyer-row${entry.paymentStatus === 'Cancelled' ? ' is-cancelled' : ''}" data-id="${entry.id}" id="entry-${entry.id}">
        <div class="cell-name">
          <div class="min-w-0">
            <div class="buyer-username">@${name}</div>
            <div class="buyer-sub">${entry.items.length} ${entry.items.length === 1 ? 'product' : 'products'} · ${count} pc${count === 1 ? '' : 's'}</div>
          </div>
        </div>
        <div class="cell-products buyer-products">
          <ul class="product-list" aria-label="Products for @${name}">${products}</ul>
          ${entry.remarks ? `<p class="remarks-note"><i class="bi bi-chat-left-text" aria-hidden="true"></i><span>${escapeHtml(entry.remarks)}</span></p>` : ''}
        </div>
        <div class="cell-payment"><span class="visually-hidden">Payment status: </span>${paymentBadge(entry)}</div>
        <div class="cell-parcel"><span class="visually-hidden">Parcel status: </span>${parcelBadge(SparkzStore.getParcelStatus(entry))}</div>
        <div class="cell-total"><span class="cell-label">Total</span><span class="buyer-total-value">${formatPeso(total)}</span>${entryFee > 0 ? `<div class="fee-note text-muted small">incl. ${formatPeso(entryFee)} fee</div>` : ''}</div>
        <div class="cell-actions dropdown">
          <button class="btn btn-icon" type="button" data-bs-toggle="dropdown" data-bs-popper-config='{"strategy":"fixed"}' aria-expanded="false" aria-label="Actions for @${name}">
            <i class="bi bi-three-dots" aria-hidden="true"></i>
          </button>
          <ul class="dropdown-menu dropdown-menu-end shadow-sm">
            <li><button class="dropdown-item${SparkzStore.isArchived(entry.orderCode) ? ' text-success' : ''}" type="button" data-action="archive-parcel" data-code="${escapeHtml(entry.orderCode)}"><i class="bi bi-box-archive${SparkzStore.isArchived(entry.orderCode) ? '-fill' : ''} me-2" aria-hidden="true"></i>${SparkzStore.isArchived(entry.orderCode) ? 'Unarchive parcel' : 'Archive parcel'}</button></li>
            <li><button class="dropdown-item" type="button" data-action="copy-oc" data-id="${entry.id}"><i class="bi bi-clipboard me-2" aria-hidden="true"></i>Copy OC</button></li>
            <li><button class="dropdown-item" type="button" data-action="edit" data-id="${entry.id}"><i class="bi bi-pencil me-2" aria-hidden="true"></i>Edit order</button></li>
            <li><hr class="dropdown-divider"></li>
            <li><button class="dropdown-item text-danger" type="button" data-action="delete" data-id="${entry.id}"><i class="bi bi-trash3 me-2" aria-hidden="true"></i>Delete</button></li>
          </ul>
        </div>
      </article>`;
  }

  function batchCard(code, entries, allInBatch, isFirstCard = false) {
    const active = allInBatch.filter((e) => e.paymentStatus !== 'Cancelled');
    const paid = allInBatch.filter((e) => e.paymentStatus === 'Paid').length;
    const pending = allInBatch.filter((e) => e.paymentStatus === 'Pending').length;
    const items = allInBatch.reduce((s, e) => s + SparkzStore.itemCount(e), 0);
    const total = active.reduce((s, e) => s + SparkzStore.entryTotalWithFee(e), 0);
    const isOpen = filtersActive() || !collapsed.has(code);
    const collapseId = `batch-${code.replace(/[^a-z0-9]/gi, '-')}`;
    const buyersLabel = `${allInBatch.length} buyer ${allInBatch.length === 1 ? 'entry' : 'entries'}`;
    const matchLabel = filtersActive() && entries.length !== allInBatch.length ? ` · ${entries.length} shown` : '';
    const batch = SparkzStore.getBatch(code);
    const archived = SparkzStore.isArchived(code);
    const dop = batch ? batch.dop : '';
    const postLink = batch ? batch.postLink : '';
    const description = batch ? batch.description || '' : '';
    const parcelStatus = batch ? batch.parcelStatus : 'Secured';
    const todayIso = new Date().toISOString().slice(0, 10);
    const overdue = Boolean(dop && dop < todayIso && allInBatch.some((e) => e.paymentStatus === 'Pending'));
    const postLinkLink = postLink && DISCORD_LINK.test(postLink)
      ? `<a href="${escapeHtml(postLink)}" target="_blank" rel="noopener noreferrer" aria-label="Open product post for ${escapeHtml(code)}" class="batch-post-link" title="${escapeHtml(postLink)}"><i class="bi bi-link-45deg" aria-hidden="true"></i></a> `
      : '';

    const body = entries.length
      ? `<div class="buyer-list">
          <div class="buyer-row buyer-head" aria-hidden="true">
            <span>Buyer</span><span>Products</span><span>Payment</span><span>Parcel</span><span class="text-end">Total</span><span></span>
          </div>
          ${entries.map(buyerRow).join('')}
        </div>`
      : `<div class="batch-empty">No buyers in this parcel yet. <a href="add-orders.html?batch=${encodeURIComponent(code)}">Add the first order</a>.</div>`;

    const firstCardClass = (isFirstCard && firstRender) ? ' sz-first-load-card' : '';
    return `
      <section class="card-soft batch-card${archived ? ' is-archived' : ''}${firstCardClass}" data-code="${escapeHtml(code)}" aria-label="Order Code ${escapeHtml(code)}">
        <div class="batch-header">
          <button class="batch-toggle" type="button" data-bs-toggle="collapse" data-bs-target="#${collapseId}"
            aria-expanded="${isOpen}" aria-controls="${collapseId}" data-code="${escapeHtml(code)}">
            <i class="bi bi-chevron-right chevron" aria-hidden="true"></i>
            <span class="batch-icon" aria-hidden="true"><i class="bi bi-box-seam"></i></span>
            <span class="batch-code">${escapeHtml(code)}${archived ? ' <span class="archived-badge">Archived</span>' : ''}</span>
          </button>
          <a class="btn btn-sm btn-soft flex-shrink-0 header-add-buyer" href="add-orders.html?batch=${encodeURIComponent(code)}" title="Add a buyer (pahabol) to ${escapeHtml(code)}">
            <i class="bi bi-person-plus" aria-hidden="true"></i><span class="d-none d-sm-inline ms-1">Add buyer</span>
          </a>
          <div class="dropdown flex-shrink-0">
            <button class="btn btn-icon" type="button" data-bs-toggle="dropdown" aria-expanded="false" aria-label="Parcel actions for ${escapeHtml(code)}">
              <i class="bi bi-three-dots" aria-hidden="true"></i>
            </button>
            <ul class="dropdown-menu dropdown-menu-end shadow-sm">
              <li><button class="dropdown-item" type="button" data-action="archive-parcel" data-code="${escapeHtml(code)}">${archived ? 'Unarchive parcel' : 'Archive parcel'}</button></li>
            </ul>
          </div>
          <span class="batch-meta">${postLinkLink}${buyersLabel} · ${items} item${items === 1 ? '' : 's'}${matchLabel}${dop ? ` · DoP ${formatDate(dop)}${overdue ? ' <span class="status-badge batch-overdue">Overdue</span>' : ''}` : ''}</span>
          ${description ? `<span class="batch-desc" title="${escapeHtml(description)}">${escapeHtml(description)}</span>` : ''}
          <div class="batch-stats d-none d-md-flex">
            <span class="mini-stat"><span class="mini-stat-label">Paid</span><span class="mini-stat-value is-paid">${paid}</span></span>
            <span class="mini-stat"><span class="mini-stat-label">Pending</span><span class="mini-stat-value is-pending">${pending}</span></span>
            <span class="mini-stat"><span class="mini-stat-label">Parcel total</span><span class="mini-stat-value">${formatPeso(total)}</span></span>
          </div>
          <select class="form-select form-select-sm flex-shrink-0" style="width: 170px" data-action="set-parcel-status" data-code="${escapeHtml(code)}" aria-label="Parcel status for ${escapeHtml(code)}">
            ${SparkzStore.PARCEL_STATUSES.map((s) => `<option value="${escapeHtml(s)}"${s === parcelStatus ? ' selected' : ''}>${escapeHtml(s)}</option>`).join('')}
          </select>
        </div>
        <div class="collapse${isOpen ? ' show' : ''}" id="${collapseId}" data-code="${escapeHtml(code)}">${body}</div>
      </section>`;
  }

  function batchGroupHead(group, archiveCount, unarchiveCount) {
    const archiveButton = archiveCount > 0
      ? `<button type="button" class="btn btn-sm btn-light-soft" data-action="archive-group" data-group="${escapeHtml(group)}">Archive all ${archiveCount}</button>`
      : '';
    const unarchiveButton = unarchiveCount > 0
      ? `<button type="button" class="btn btn-sm btn-light-soft" data-action="unarchive-group" data-group="${escapeHtml(group)}">Unarchive all ${unarchiveCount}</button>`
      : '';
    return `
      <section class="batch-group" data-group="${escapeHtml(group)}">
        <div class="batch-group-head d-flex align-items-center justify-content-between mb-2">
          <span class="batch-group-title">${escapeHtml(group)}</span>
          <span class="batch-group-meta small text-muted">${archiveCount + unarchiveCount} parcel${archiveCount + unarchiveCount === 1 ? '' : 's'}</span>
          ${showArchived ? unarchiveButton : archiveButton}
        </div>
      </section>`;
  }

  function render() {
    const entries = SparkzStore.getEntries();
    const allBatches = SparkzStore.getBatches();
    const batches = showArchived ? allBatches : allBatches.filter((b) => !b.archivedAt);
    /* Entries of archived parcels only count when archived parcels are shown. */
    const visibleEntries = entries.filter((e) => showArchived || !SparkzStore.isArchived(e.orderCode));
    renderSummary(visibleEntries);

    /* Count-up on summary tiles: only on first render after content is visible. */
    if (firstRender) {
      [el.paidAmount, el.unpaidAmount, el.readyCount, el.nextDopValue].forEach((tile) => {
        if (tile && tile.textContent.trim() !== '—') Sparkz.countUp(tile);
      });
    }

    const searchText = el.search.value.trim().toLowerCase().replace(/^@/, '');
    descMatchedCodes = new Set(
      batches.filter((b) => b.description && b.description.toLowerCase().includes(searchText)).map((b) => b.code),
    );

    const filtered = visibleEntries.filter(matches);
    const active = filtersActive();

    /* Group parcels by order-code prefix (KR2, KR3, CN3…) so each group gets
       its own heading with Archive all / Unarchive all actions. Newest round
       first; parcels inside a group sort by code. */
    const groupOrder = batchGroups();
    const sections = groupSections(batches, groupOrder);

    const cards = [];
    let firstCardDone = false;
    sections.forEach(({ group, batches: groupBatches }) => {
      let groupCards = '';
      groupBatches.forEach((batch) => {
        const all = visibleEntries.filter((e) => e.orderCode === batch.code);
        const shown = filtered.filter((e) => e.orderCode === batch.code);
        if (active && !shown.length) return;
        groupCards += batchCard(batch.code, shown, all, !firstCardDone);
        firstCardDone = true;
      });
      if (!groupCards) return;
      const archiveCount = groupBatches.filter((b) => !b.archivedAt).length;
      const unarchiveCount = groupBatches.filter((b) => b.archivedAt).length;
      cards.push(batchGroupHead(group, archiveCount, unarchiveCount));
      cards.push(groupCards);
    });

    el.list.innerHTML = cards.join('');
    updateArchivedCount();

    /* After first render, disable further first-load animations. */
    if (firstRender) firstRender = false;

    const totallyEmpty = entries.length === 0;
    let emptyHtml;
    if (totallyEmpty) {
      emptyHtml = `<div class="empty-icon" aria-hidden="true"><i class="bi bi-box-seam"></i></div>
         <h2 class="h5 fw-bold">No orders yet</h2>
         <p class="text-muted mb-3">Your masterlist is empty. <a href="add-orders.html" class="text-primary fw-semibold text-decoration-none">Add your first order →</a></p>`;
    } else if (!showArchived && allBatches.length && batches.length === 0) {
      emptyHtml = `<div class="empty-icon" aria-hidden="true"><i class="bi bi-box-seam"></i></div>
         <h2 class="h5 fw-bold">All parcels are archived</h2>
         <p class="text-muted mb-3">Every parcel is archived. Turn on “Show archived” to see them.</p>`;
    } else {
      emptyHtml = `<div class="empty-icon" aria-hidden="true"><i class="bi bi-search"></i></div>
         <h2 class="h5 fw-bold">No matching entries</h2>
         <p class="text-muted mb-3">Try a different search or clear your filters.</p>
         <button type="button" class="btn btn-soft" id="emptyReset">Reset filters</button>`;
    }
    el.empty.innerHTML = emptyHtml;
    el.empty.classList.toggle('d-none', cards.length > 0);
    if (!totallyEmpty) el.empty.querySelector('#emptyReset')?.addEventListener('click', resetFilters);
    el.resultMeta.textContent = active
      ? `Showing ${filtered.length} of ${visibleEntries.length} buyer entries`
      : `${visibleEntries.length} buyer entries across ${batches.length} parcels`;

    if (highlightId) {
      const row = document.getElementById(`entry-${highlightId}`);
      if (row) {
        row.classList.add('is-highlight');
        row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      highlightId = null;
      history.replaceState(null, '', window.location.pathname);
    }
  }

  function toggleArchiveParcel(code) {
    const wasArchived = SparkzStore.isArchived(code);
    const changed = wasArchived ? SparkzStore.unarchiveBatches([code]) : SparkzStore.archiveBatches([code]);
    if (!changed.length) return;
    render();
    showToast(`${wasArchived ? 'Unarchived' : 'Archived'} <strong>${escapeHtml(code)}</strong>.`, {
      variant: 'dark',
      delay: 6000,
      action: {
        label: 'Undo',
        onClick: () => {
          const back = wasArchived ? SparkzStore.archiveBatches(changed) : SparkzStore.unarchiveBatches(changed);
          render();
          showToast(back.length ? `Restored <strong>${escapeHtml(code)}</strong>.` : `Archived <strong>${escapeHtml(code)}</strong> again.`);
        },
      },
    });
  }

  function confirmArchiveGroup(button) {
    const group = button.dataset.group;
    const isArchive = button.dataset.action === 'archive-group';
    const groupBatches = SparkzStore.getBatches().filter((b) => groupOfCode(b.code) === group);
    const codes = (isArchive ? groupBatches.filter((b) => !b.archivedAt) : groupBatches.filter((b) => b.archivedAt)).map((b) => b.code);
    if (!codes.length) return;
    showConfirm({
      title: isArchive ? 'Archive parcels?' : 'Unarchive parcels?',
      body: `This ${isArchive ? 'archives' : 'unarchives'} <strong>${codes.length}</strong> parcel${codes.length === 1 ? '' : 's'} in group “${escapeHtml(group)}”.`,
      label: isArchive ? 'Archive all' : 'Unarchive all',
      onConfirm: () => {
        const changed = (isArchive ? SparkzStore.archiveBatches : SparkzStore.unarchiveBatches)(codes);
        render();
        showToast(`${changed.length} parcel${changed.length === 1 ? '' : 's'} ${isArchive ? 'archived' : 'unarchived'}.`, {
          variant: 'dark',
          delay: 6000,
          action: {
            label: 'Undo',
            onClick: () => {
              const back = (isArchive ? SparkzStore.unarchiveBatches : SparkzStore.archiveBatches)(changed);
              render();
              showToast(back.length ? 'Undid.' : 'Nothing to undo.');
            },
          },
        });
      },
    });
  }

  /* ---------- Quick payment status change from the badge ---------- */

  /* One popover at a time, rendered at body level so a parcel card's
     overflow:hidden can never clip it. */
  let payMenu = null; // { badge, id, entry, menu }
  let payMenuReady = false;

  function closePayMenu(returnFocus) {
    if (!payMenu) return;
    payMenu.menu.remove();
    payMenu.badge.setAttribute('aria-expanded', 'false');
    if (returnFocus) payMenu.badge.focus();
    payMenu = null;
  }

  function ensurePayMenuListeners() {
    if (payMenuReady) return;
    payMenuReady = true;
    document.addEventListener('click', (event) => {
      if (!payMenu) return;
      if (payMenu.menu.contains(event.target)) return;
      if (payMenu.badge.contains(event.target)) return;
      closePayMenu();
    });
    window.addEventListener('scroll', () => { if (payMenu) closePayMenu(); }, true);
  }

  function positionMenu(menu, badge) {
    const rect = badge.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 8;
    let top = rect.bottom + 6;
    if (top + box.height > vh - pad && rect.top - box.height - 6 >= pad) top = rect.top - box.height - 6;
    if (top < pad) top = pad;
    if (top + box.height > vh - pad) top = vh - box.height - pad;
    let left = rect.left;
    if (left < pad) left = pad;
    if (left + box.width > vw - pad) left = vw - box.width - pad;
    if (left < pad) left = pad;
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
  }

  function openPayMenu(badge) {
    const id = badge.dataset.id;
    const entry = SparkzStore.getEntry(id);
    if (!entry) return;
    closePayMenu();
    ensurePayMenuListeners();

    const menu = document.createElement('div');
    menu.className = 'sz-pay-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Payment status');
    menu.style.position = 'fixed';
    menu.style.top = '0';
    menu.style.left = '0';
    menu.style.visibility = 'hidden';
    SparkzStore.PAYMENT_STATUSES.forEach((status) => {
      const checked = status === entry.paymentStatus;
      const item = document.createElement('button');
      item.type = 'button';
      item.setAttribute('role', 'menuitemradio');
      item.ariaChecked = checked;
      item.className = 'sz-pay-menu-item';
      item.dataset.status = status;
      item.innerHTML = `<span>${escapeHtml(status)}</span>${checked ? '<span aria-hidden="true">✓</span>' : ''}`;
      menu.appendChild(item);
    });
    document.body.appendChild(menu);
    positionMenu(menu, badge);
    menu.style.visibility = '';
    menu.querySelector('[role="menuitemradio"]').focus();

    badge.setAttribute('aria-expanded', 'true');
    payMenu = { badge, id, entry, menu };

    menu.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') { event.preventDefault(); closePayMenu(true); return; }
      if (event.key === 'Tab') { event.preventDefault(); closePayMenu(); return; }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const items = [...menu.querySelectorAll('[role="menuitemradio"]')];
        const index = items.indexOf(document.activeElement);
        let next = index;
        if (event.key === 'ArrowDown') next = index < items.length - 1 ? index + 1 : 0;
        else next = index > 0 ? index - 1 : items.length - 1;
        items[next]?.focus();
      }
    });

    menu.addEventListener('click', (event) => {
      const item = event.target.closest('[role="menuitemradio"]');
      if (!item) return;
      const status = item.dataset.status;
      if (status === entry.paymentStatus) { closePayMenu(); return; }
      const previous = entry.paymentStatus;
      const ok = SparkzStore.updateEntry(id, {
        username: entry.username,
        items: entry.items,
        paymentStatus: status,
        remarks: entry.remarks,
      });
      closePayMenu();
      if (!ok) return;
      render();
      showPayToast(id, entry.username, status, previous);
    });
  }

  function showPayToast(id, username, status, previous) {
    showToast(`<strong>@${escapeHtml(username)}</strong> marked <strong>${escapeHtml(status)}</strong>.`, {
      variant: 'dark',
      delay: 6000,
      action: {
        label: 'Undo',
        onClick: () => {
          const entry = SparkzStore.getEntry(id);
          if (!entry) return;
          const ok = SparkzStore.updateEntry(id, {
            username: entry.username,
            items: entry.items,
            paymentStatus: previous,
            remarks: entry.remarks,
          });
          if (!ok) return;
          render();
          showToast(`<strong>@${escapeHtml(username)}</strong> marked <strong>${escapeHtml(previous)}</strong>.`);
        },
      },
    });
  }

  /* Remember which parcels the user collapsed so re-renders keep their state */
  el.list.addEventListener('hide.bs.collapse', (e) => {
    if (e.target.dataset.code) collapsed.add(e.target.dataset.code);
  });
  el.list.addEventListener('show.bs.collapse', (e) => {
    if (e.target.dataset.code) collapsed.delete(e.target.dataset.code);
  });

  /* Parcel status is per Order Code: changing it on a card updates every buyer
     of that parcel. Click/keydown on the select must not toggle the card. */
  el.list.addEventListener('change', (event) => {
    const select = event.target.closest('select[data-action="set-parcel-status"]');
    if (!select) return;
    const code = select.dataset.code;
    if (!SparkzStore.setBatchParcelStatus(code, select.value)) return;
    render();
    showToast(`${escapeHtml(code)} marked ${escapeHtml(select.value)}.`);
  });
  el.list.addEventListener('click', (event) => {
    if (event.target.closest('select[data-action="set-parcel-status"]')) event.stopPropagation();
  });
  el.list.addEventListener('keydown', (event) => {
    if (event.target.closest('select[data-action="set-parcel-status"]')) event.stopPropagation();
  });
  el.list.addEventListener('click', (event) => {
    const badge = event.target.closest('button.status-badge[data-id]');
    if (!badge) return;
    event.stopPropagation();
    if (payMenu && payMenu.badge === badge) { closePayMenu(); return; }
    closePayMenu();
    openPayMenu(badge);
  });
  el.list.addEventListener('keydown', (event) => {
    const badge = event.target.closest('button.status-badge[data-id]');
    if (!badge) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (payMenu && payMenu.badge === badge) { closePayMenu(); return; }
      closePayMenu();
      openPayMenu(badge);
    }
  });

  function setAll(open) {
    SparkzStore.getBatches().forEach((b) => (open ? collapsed.delete(b.code) : collapsed.add(b.code)));
    el.list.querySelectorAll('.collapse').forEach((c) => bootstrap.Collapse.getOrCreateInstance(c, { toggle: false })[open ? 'show' : 'hide']());
  }
  document.getElementById('expandAll').addEventListener('click', () => setAll(true));
  document.getElementById('collapseAll').addEventListener('click', () => setAll(false));

  let searchTimer;
  el.search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120);
  });
  [el.batchFilter, el.paymentFilter, el.parcelFilter].forEach((s) => s.addEventListener('change', render));

  /* Below 992px only the search row sticks, so pin it just under the mobile
     topbar's actual height instead of hard-coding a guess. */
  const topbar = document.getElementById('topbar');
  const filterSticky = document.getElementById('filterSticky');
  function syncStickyTop() {
    if (topbar && filterSticky) filterSticky.style.top = `${Math.round(topbar.getBoundingClientRect().height)}px`;
  }
  syncStickyTop();
  window.addEventListener('resize', syncStickyTop);
  window.addEventListener('load', syncStickyTop);

  function resetFilters() {
    el.search.value = '';
    el.batchFilter.value = '';
    el.paymentFilter.value = '';
    el.parcelFilter.value = '';
    render();
    el.search.focus();
  }
  document.getElementById('resetFilters').addEventListener('click', resetFilters);
  document.getElementById('emptyReset').addEventListener('click', resetFilters);

  if (el.showArchived) {
    el.showArchived.addEventListener('change', () => {
      showArchived = el.showArchived.checked;
      render();
    });
  }

  /* ---------- Edit ---------- */
  const editModalEl = document.getElementById('editModal');
  const editModal = new bootstrap.Modal(editModalEl);
  const editForm = document.getElementById('editForm');
  const editTotal = document.getElementById('editTotal');
  const editItemCount = document.getElementById('editItemCount');
  const editor = new ProductEditor(document.getElementById('editProducts'), {
    onChange: (total, count) => {
      editTotal.textContent = formatPeso(total);
      editItemCount.textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    },
  });
  fillSelect(document.getElementById('editPayment'), SparkzStore.PAYMENT_STATUSES);
  document.getElementById('editAddItem').addEventListener('click', () => editor.add());

  let editingId = null;
  function openEdit(id) {
    const entry = SparkzStore.getEntry(id);
    if (!entry) return;
    editingId = id;
    editForm.classList.remove('was-validated');
    document.getElementById('editOrderCode').textContent = entry.orderCode;
    document.getElementById('editUsername').value = entry.username;
    document.getElementById('editPayment').value = entry.paymentStatus;
    document.getElementById('editRemarks').value = entry.remarks || '';
    editor.setItems(entry.items);

    const moveTarget = document.getElementById('moveTarget');
    const others = [...SparkzStore.getBatches()].reverse().filter((b) => b.code !== entry.orderCode);
    moveTarget.innerHTML = others.map((b) => `<option value="${escapeHtml(b.code)}">${escapeHtml(b.code)}</option>`).join('');
    document.getElementById('editMoveEntry').disabled = others.length === 0;

    editModal.show();
  }

  editForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!editForm.checkValidity()) {
      editForm.classList.add('was-validated');
      editForm.querySelector(':invalid')?.focus();
      return;
    }
    const username = document.getElementById('editUsername').value.trim().replace(/^@+/, '');
    SparkzStore.updateEntry(editingId, {
      username,
      items: editor.getItems(),
      paymentStatus: document.getElementById('editPayment').value,
      remarks: document.getElementById('editRemarks').value.trim(),
    });
    const id = editingId;
    editModal.hide();
    render();
    document.getElementById(`entry-${id}`)?.classList.add('is-highlight');
    showToast(`Updated <strong>@${escapeHtml(username)}</strong>’s order.`);
  });

  const moveModal = new bootstrap.Modal(document.getElementById('moveModal'));
  document.getElementById('confirmMove').addEventListener('click', () => {
    if (!editingId) return;
    const entry = SparkzStore.getEntry(editingId);
    const target = document.getElementById('moveTarget').value;
    if (!target || target === entry.orderCode) { moveModal.hide(); return; }
    const ok = SparkzStore.moveEntry(editingId, target);
    moveModal.hide();
    if (!ok) return;
    collapsed.delete(target);
    render();
    document.getElementById(`entry-${editingId}`)?.classList.add('is-highlight');
    showToast(`Moved <strong>@${escapeHtml(entry.username)}</strong> to <strong>${escapeHtml(target)}</strong>.`);
  });

  /* ---------- Delete ---------- */
  const deleteModal = new bootstrap.Modal(document.getElementById('deleteModal'));
  let deletingId = null;
  function openDelete(id) {
    const entry = SparkzStore.getEntry(id);
    if (!entry) return;
    deletingId = id;
    document.getElementById('deleteModalText').innerHTML =
      `This removes <strong>@${escapeHtml(entry.username)}</strong>’s order (${formatPeso(SparkzStore.entryTotalWithFee(entry))}) from parcel <strong>${escapeHtml(entry.orderCode)}</strong>.`;
    deleteModal.show();
  }
  document.getElementById('confirmDelete').addEventListener('click', () => {
    const entry = SparkzStore.getEntry(deletingId);
    SparkzStore.deleteEntry(deletingId);
    deleteModal.hide();
    render();
    Sparkz.renderShell();
    if (entry) showToast(`Deleted <strong>@${escapeHtml(entry.username)}</strong>’s order from ${escapeHtml(entry.orderCode)}.`, { variant: 'info' });
  });

  /* Copy the order confirmation for one buyer entry to the clipboard. */
  function copyOc(id) {
    const entry = SparkzStore.getEntry(id);
    if (!entry) return;
    const settings = SparkzStore.getSettings() || {};
    const template = settings.confirmationTemplate || SparkzStore.DEFAULT_TEMPLATE;
    const batch = entry.orderCode ? SparkzStore.getBatch(entry.orderCode) : null;
    const postLink = entry.postLink ?? (batch ? batch.postLink : '');
    const dop = entry.dop ?? (batch ? batch.dop : '');
    const missing = [];
    if (template.includes('{post_link}') && !postLink) missing.push('post link');
    if (template.includes('{dop}') && !dop) missing.push('DoP');
    const message = renderConfirmation(entry);
    copyText(message).then(
      () => {
        showToast(`Order confirmation for <strong>@${escapeHtml(entry.username)}</strong> copied.`);
        if (missing.length) {
          showToast(`Copied, but ${escapeHtml(entry.orderCode)} has no ${missing.join(' / ')} set.`, { variant: 'warning' });
        }
      },
      () => showToast(`Failed to copy order confirmation for <strong>@${escapeHtml(entry.username)}</strong>.`, { variant: 'danger' }),
    );
  }

  /* Clipboard write with a hidden-textarea fallback for pages without
     navigator.clipboard (e.g. file://). */
  function copyText(text) {
    if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    textarea.remove();
    return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
  }

  el.list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const toggle = button.closest('.dropdown')?.querySelector('[data-bs-toggle="dropdown"]');
    if (toggle) bootstrap.Dropdown.getInstance(toggle)?.hide();
    if (button.dataset.action === 'edit') openEdit(button.dataset.id);
    if (button.dataset.action === 'delete') openDelete(button.dataset.id);
    if (button.dataset.action === 'copy-oc') copyOc(button.dataset.id);
    if (button.dataset.action === 'archive-parcel') toggleArchiveParcel(button.dataset.code);
    if (button.dataset.action === 'archive-group' || button.dataset.action === 'unarchive-group') confirmArchiveGroup(button);
  });

  if (readyOk) {
    populateFilters();
    render();
  }
});
