(function () {
  'use strict';

  const API_BASE = '/api/credit-ledger';

  const state = {
    ledger: null,
    selectedClientId: null,
    selectedProjectId: null,
    editing: { shipmentId: null, paymentId: null, receiptId: null },
    autoSave: null,
    dirty: false,
    saving: false,
    lastLoadedAt: null
  };

  const els = {};

  function $(id) { return document.getElementById(id); }

  function todayIso() {
    const d = new Date();
    const tz = d.getTimezoneOffset() * 60_000;
    return new Date(d.getTime() - tz).toISOString().slice(0, 10);
  }

  function uid(prefix) {
    try { return `${prefix}_${crypto.randomUUID()}`; } catch (_) {}
    return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
  }

  function toNumber(v) {
    if (v === null || typeof v === 'undefined' || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function toInt(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return null;
    return Math.trunc(n);
  }

  function toCents(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 0;
    return Math.round(n * 100);
  }

  function fromCents(cents) {
    const v = (Number(cents || 0) / 100);
    return v.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function addMonths(isoDate, months) {
    const [y, m, d] = String(isoDate || '').split('-').map(Number);
    if (!y || !m || !d) return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    const origDay = date.getUTCDate();
    date.setUTCMonth(date.getUTCMonth() + months);
    if (date.getUTCDate() !== origDay) {
      date.setUTCDate(0);
    }
    return date.toISOString().slice(0, 10);
  }

  function compareIso(a, b) {
    return String(a || '').localeCompare(String(b || ''));
  }

  function setDirty(nextDirty) {
    state.dirty = Boolean(nextDirty);
    renderSaveBadge();
  }

  function renderSaveBadge(extraText) {
    const badge = els.saveStatusBadge;
    if (!badge) return;
    if (!state.ledger) {
      badge.className = 'badge text-bg-secondary';
      badge.textContent = 'Загрузка…';
      return;
    }
    if (state.saving) {
      badge.className = 'badge text-bg-warning';
      badge.textContent = 'Сохранение…';
      return;
    }
    if (state.dirty) {
      badge.className = 'badge text-bg-danger';
      badge.textContent = extraText || 'Есть несохраненные изменения';
      return;
    }
    badge.className = 'badge text-bg-success';
    badge.textContent = extraText || 'Сохранено';
  }

  async function apiGet() {
    const r = await fetch(API_BASE, { credentials: 'same-origin' });
    if (!r.ok) throw new Error(`GET failed: ${r.status}`);
    return r.json();
  }

  async function apiPut(ledger) {
    const r = await fetch(API_BASE, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ledger),
      credentials: 'same-origin'
    });
    const payload = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = payload?.message || payload?.error || `PUT failed: ${r.status}`;
      const err = new Error(msg);
      err.code = payload?.error || String(r.status);
      err.payload = payload;
      throw err;
    }
    return payload;
  }

  async function apiImport(ledger, { force } = {}) {
    const r = await fetch(`${API_BASE}/import${force ? '?force=1' : ''}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ledger),
      credentials: 'same-origin'
    });
    const payload = await r.json().catch(() => ({}));
    if (!r.ok) {
      const msg = payload?.message || payload?.error || `IMPORT failed: ${r.status}`;
      const err = new Error(msg);
      err.code = payload?.error || String(r.status);
      err.payload = payload;
      throw err;
    }
    return payload;
  }

  function ledgerMetaText() {
    if (!state.ledger) return '—';
    const rev = state.ledger.rev ?? '—';
    const updatedAt = state.ledger.updatedAt ? new Date(state.ledger.updatedAt).toLocaleString('ru-RU') : '—';
    return `Версия: ${rev} • Обновлено: ${updatedAt}`;
  }

  function getClient(clientId) {
    return state.ledger?.clients?.find(c => c.id === clientId) || null;
  }

  function getProject(projectId) {
    return state.ledger?.projects?.find(p => p.id === projectId) || null;
  }

  function getProjectsByClient(clientId) {
    return (state.ledger?.projects || []).filter(p => p.clientId === clientId);
  }

  function getShipmentsByProject(projectId) {
    return (state.ledger?.shipments || []).filter(s => s.projectId === projectId);
  }

  function getPaymentsByProject(projectId) {
    return (state.ledger?.payments || []).filter(p => p.projectId === projectId);
  }

  function getReceiptsByProject(projectId) {
    return (state.ledger?.equipmentReceipts || []).filter(r => r.projectId === projectId);
  }

  function normalizePct(v, fallback) {
    const n = toNumber(v);
    if (n === null) return fallback;
    return Math.max(0, Math.min(100, n));
  }

  function computeProjectFinance(project) {
    if (!project) return null;
    const currency = project.currency || 'RUB';
    const upfrontPct = normalizePct(project.upfrontPct, 0);
    const creditMonths = Math.max(1, toInt(project.creditMonths) || 6);
    const defaultUnitPriceCents = project.unitPrice != null ? toCents(project.unitPrice) : null;

    const shipments = getShipmentsByProject(project.id)
      .slice()
      .sort((a, b) => compareIso(a.date, b.date));

    const dues = [];
    let shippedUnits = 0;
    let unpricedShipments = 0;
    let unpricedUnits = 0;

    for (const s of shipments) {
      const unitsQty = Math.max(0, toInt(s.unitsQty) || 0);
      if (!unitsQty) continue;
      shippedUnits += unitsQty;

      const unitPriceCents = s.unitPrice != null ? toCents(s.unitPrice) : defaultUnitPriceCents;
      if (unitPriceCents === null) {
        unpricedShipments += 1;
        unpricedUnits += unitsQty;
        continue;
      }
      const totalCents = unitsQty * unitPriceCents;
      const upfrontCents = Math.round(totalCents * (upfrontPct / 100));
      const creditCents = totalCents - upfrontCents;

      dues.push({
        id: `due_${s.id}_upfront`,
        kind: 'upfront',
        shipmentId: s.id,
        date: s.date || null,
        amountCents: upfrontCents
      });

      if (creditCents > 0) {
        const base = Math.floor(creditCents / creditMonths);
        let remainder = creditCents - base * creditMonths;
        for (let i = 1; i <= creditMonths; i++) {
          const extra = remainder > 0 ? 1 : 0;
          remainder -= extra;
          dues.push({
            id: `due_${s.id}_m${i}`,
            kind: 'installment',
            shipmentId: s.id,
            date: addMonths(s.date, i),
            amountCents: base + extra
          });
        }
      }
    }

    dues.sort((a, b) => compareIso(a.date, b.date));

    const payments = getPaymentsByProject(project.id)
      .slice()
      .sort((a, b) => compareIso(a.date, b.date));

    const duePaid = new Map();
    const allocations = [];
    let paidTotalCents = 0;
    let paymentsTotalCents = 0;

    for (const p of payments) {
      let amountLeft = toCents(p.amount);
      if (!amountLeft) continue;
      paymentsTotalCents += amountLeft;
      paidTotalCents += amountLeft;
      for (const d of dues) {
        if (amountLeft <= 0) break;
        const already = duePaid.get(d.id) || 0;
        const need = Math.max(0, d.amountCents - already);
        if (!need) continue;
        const take = Math.min(need, amountLeft);
        duePaid.set(d.id, already + take);
        amountLeft -= take;
        allocations.push({ paymentId: p.id, dueId: d.id, cents: take });
      }
    }

    const now = todayIso();
    let totalDueCents = 0;
    let totalDebtCents = 0;
    let overdueCents = 0;
    let nextDue = null;

    const schedule = dues.map(d => {
      const paid = duePaid.get(d.id) || 0;
      const left = Math.max(0, d.amountCents - paid);
      totalDueCents += d.amountCents;
      totalDebtCents += left;
      const isOverdue = left > 0 && d.date && compareIso(d.date, now) < 0;
      if (isOverdue) overdueCents += left;
      const isUpcoming = left > 0 && d.date && compareIso(d.date, now) >= 0;
      if (isUpcoming && (!nextDue || compareIso(d.date, nextDue.date) < 0)) {
        nextDue = { date: d.date, amountCents: left };
      }
      return {
        ...d,
        paidCents: paid,
        leftCents: left,
        status: left <= 0 ? 'paid' : (isOverdue ? 'overdue' : 'due')
      };
    });

    return {
      currency,
      shippedUnits,
      totalDueCents,
      paidTotalCents: Math.min(paidTotalCents, totalDueCents),
      paymentsTotalCents,
      totalDebtCents,
      overdueCents,
      nextDue,
      schedule,
      allocations,
      unpricedShipments,
      unpricedUnits
    };
  }

  function computeProjectEquipment(project) {
    if (!project || project.type !== 'rebuild') return null;
    const bom = Array.isArray(project.bom) ? project.bom : [];
    const receipts = getReceiptsByProject(project.id);
    const shipments = getShipmentsByProject(project.id);
    const shippedUnits = shipments.reduce((sum, s) => sum + (toInt(s.unitsQty) || 0), 0);

    const receivedByName = new Map();
    for (const r of receipts) {
      const name = String(r.itemName || '').trim();
      if (!name) continue;
      receivedByName.set(name, (receivedByName.get(name) || 0) + (toInt(r.qty) || 0));
    }

    const usedByName = new Map();
    for (const row of bom) {
      const name = String(row.name || '').trim();
      const perUnit = Math.max(0, toInt(row.qtyPerUnit) || 0);
      if (!name || !perUnit) continue;
      usedByName.set(name, shippedUnits * perUnit);
    }

    const availableByName = new Map();
    const keys = new Set([...receivedByName.keys(), ...usedByName.keys()]);
    for (const k of keys) {
      availableByName.set(k, (receivedByName.get(k) || 0) - (usedByName.get(k) || 0));
    }

    let buildableUnits = null;
    const constraints = [];
    for (const row of bom) {
      const name = String(row.name || '').trim();
      const perUnit = Math.max(0, toInt(row.qtyPerUnit) || 0);
      if (!name || !perUnit) continue;
      const available = availableByName.get(name) || 0;
      const possible = Math.floor(available / perUnit);
      constraints.push({ name, perUnit, available, possible });
      buildableUnits = buildableUnits === null ? possible : Math.min(buildableUnits, possible);
    }

    return { shippedUnits, receivedByName, usedByName, availableByName, buildableUnits, constraints };
  }

  function renderProjectBomStats(project) {
    if (!els.bomStats) return;
    const show = project?.type === 'rebuild';
    if (!show) {
      els.bomStats.textContent = 'Доступно только для проектов “Переделка”.';
      return;
    }
    const eq = computeProjectEquipment(project);
    if (!eq || eq.constraints.length === 0) {
      els.bomStats.textContent = 'Укажите состав установки, чтобы увидеть, сколько можно собрать.';
      return;
    }
    const negative = eq.constraints.filter(c => c.available < 0);
    const warn = negative.length ? ` • Внимание: нехватка по: ${negative.map(c => c.name).join(', ')}` : '';
    els.bomStats.textContent = `Можно собрать: ${Math.max(0, eq.buildableUnits ?? 0)} установок (остатки после отгрузок).${warn}`;
  }

  function computeAllKPIs() {
    const clientsCount = state.ledger?.clients?.length || 0;
    const projects = state.ledger?.projects || [];
    const activeProjectsCount = projects.filter(p => (p.status || 'active') === 'active').length;

    let debtCents = 0;
    let overdueCents = 0;
    let projectsWithDebt = 0;
    for (const p of projects) {
      const fin = computeProjectFinance(p);
      if (!fin) continue;
      if (fin.totalDebtCents > 0) projectsWithDebt += 1;
      debtCents += fin.totalDebtCents;
      overdueCents += fin.overdueCents;
    }
    return { clientsCount, activeProjectsCount, projectsWithDebt, debtCents, overdueCents };
  }

  function computeGlobalSummary() {
    const projects = state.ledger?.projects || [];
    const payments = state.ledger?.payments || [];
    const shipments = state.ledger?.shipments || [];

    let receivedCents = 0;
    let paymentsCount = 0;
    for (const p of payments) {
      const amt = toCents(p.amount);
      if (!amt) continue;
      receivedCents += amt;
      paymentsCount += 1;
    }

    let shippedUnits = 0;
    let shipmentsCount = 0;
    for (const s of shipments) {
      shippedUnits += Math.max(0, toInt(s.unitsQty) || 0);
      shipmentsCount += 1;
    }

    let totalDueCents = 0;
    let debtCents = 0;
    let overdueCents = 0;
    let activeProjects = 0;
    let nextDue = null;

    for (const pr of projects) {
      if ((pr.status || 'active') === 'active') activeProjects += 1;
      const fin = computeProjectFinance(pr);
      if (!fin) continue;
      totalDueCents += fin.totalDueCents || 0;
      debtCents += fin.totalDebtCents || 0;
      overdueCents += fin.overdueCents || 0;
      if (fin.nextDue?.date) {
        if (!nextDue || compareIso(fin.nextDue.date, nextDue.date) < 0) {
          nextDue = { date: fin.nextDue.date, amountCents: fin.nextDue.amountCents || 0 };
        }
      }
    }

    return {
      receivedCents,
      paymentsCount,
      shippedUnits,
      shipmentsCount,
      totalDueCents,
      debtCents,
      overdueCents,
      activeProjects,
      nextDue
    };
  }

  function computeClientSummary(clientId) {
    const projects = getProjectsByClient(clientId);
    let debtCents = 0;
    let overdueCents = 0;
    let shippedUnits = 0;
    let totalDueCents = 0;
    let paidScheduledCents = 0;
    let receivedCents = 0;
    let nextDue = null;
    let activeProjects = 0;
    for (const p of projects) {
      if ((p.status || 'active') === 'active') activeProjects += 1;
      const fin = computeProjectFinance(p);
      if (!fin) continue;
      shippedUnits += fin.shippedUnits || 0;
      debtCents += fin.totalDebtCents || 0;
      overdueCents += fin.overdueCents || 0;
      totalDueCents += fin.totalDueCents || 0;
      paidScheduledCents += fin.paidTotalCents || 0;
      receivedCents += fin.paymentsTotalCents || 0;
      if (fin.nextDue?.date) {
        if (!nextDue || compareIso(fin.nextDue.date, nextDue.date) < 0) {
          nextDue = { date: fin.nextDue.date, amountCents: fin.nextDue.amountCents || 0 };
        }
      }
    }
    return { debtCents, overdueCents, shippedUnits, nextDue, activeProjects, projectsCount: projects.length, totalDueCents, paidScheduledCents, receivedCents };
  }

  function buildClientStatementRows(clientId) {
    const projects = getProjectsByClient(clientId);
    const projectMap = new Map(projects.map(p => [p.id, p]));
    const projectIds = new Set(projectMap.keys());
    const events = [];

    for (const s of (state.ledger?.shipments || [])) {
      if (!projectIds.has(s.projectId)) continue;
      const p = projectMap.get(s.projectId);
      const units = Math.max(0, toInt(s.unitsQty) || 0);
      const explicitUnitPriceCents = s.unitPrice != null ? toCents(s.unitPrice) : null;
      const defaultUnitPriceCents = p?.unitPrice != null ? toCents(p.unitPrice) : null;
      const unitPriceCents = explicitUnitPriceCents !== null ? explicitUnitPriceCents : defaultUnitPriceCents;
      const shipmentCents = unitPriceCents === null ? null : (unitPriceCents * units);
      events.push({
        kind: 'shipment',
        date: s.date || '',
        createdAt: s.createdAt || '',
        projectId: p?.id || '',
        projectName: p?.name || '—',
        terminal: s.terminalNumber || '',
        units,
        unitPriceCents,
        shipmentCents,
        paymentCents: 0,
        method: '',
        notes: s.notes || ''
      });
    }

    for (const pay of (state.ledger?.payments || [])) {
      if (!projectIds.has(pay.projectId)) continue;
      const p = projectMap.get(pay.projectId);
      events.push({
        kind: 'payment',
        date: pay.date || '',
        createdAt: pay.createdAt || '',
        projectId: p?.id || '',
        projectName: p?.name || '—',
        terminal: '',
        units: 0,
        unitPriceCents: null,
        shipmentCents: null,
        paymentCents: Math.max(0, toCents(pay.amount)),
        method: pay.method || '',
        notes: pay.notes || ''
      });
    }

    events.sort((a, b) => {
      const byDate = compareIso(a.date, b.date);
      if (byDate) return byDate;
      if (a.kind !== b.kind) return a.kind === 'shipment' ? -1 : 1;
      return compareIso(a.createdAt, b.createdAt);
    });

    let shippedKnownCents = 0;
    let paidCents = 0;
    let shippedUnits = 0;
    let unpricedShipments = 0;
    let unpricedUnits = 0;

    const rows = events.map(ev => {
      if (ev.kind === 'shipment') {
        shippedUnits += ev.units;
        if (ev.shipmentCents === null) {
          unpricedShipments += 1;
          unpricedUnits += ev.units;
        } else {
          shippedKnownCents += ev.shipmentCents;
        }
      } else {
        paidCents += ev.paymentCents;
      }

      return {
        ...ev,
        balanceCents: shippedKnownCents - paidCents
      };
    });

    return {
      rows,
      shippedUnits,
      shippedKnownCents,
      paidCents,
      balanceCents: shippedKnownCents - paidCents,
      unpricedShipments,
      unpricedUnits
    };
  }

  function renderKPIs() {
    const k = computeAllKPIs();
    els.kpiClients.textContent = String(k.clientsCount);
    els.kpiClientsSub.textContent = k.clientsCount === 0 ? 'Нет клиентов' : 'Всего в реестре';
    els.kpiProjects.textContent = String(k.activeProjectsCount);
    els.kpiProjectsSub.textContent = `Проектов с долгом: ${k.projectsWithDebt}`;
    els.kpiDebt.textContent = `${fromCents(k.debtCents)} ₽`;
    els.kpiDebtSub.textContent = 'Остаток к оплате (предоплата + рассрочка)';
    els.kpiOverdue.textContent = `${fromCents(k.overdueCents)} ₽`;
    els.kpiOverdueSub.textContent = 'Просроченные суммы';

    const g = computeGlobalSummary();
    if (els.kpiReceived) {
      els.kpiReceived.textContent = `${fromCents(g.receivedCents)} ₽`;
      els.kpiReceivedSub.textContent = `Платежей: ${g.paymentsCount}`;
    }
    if (els.kpiShipped) {
      els.kpiShipped.textContent = String(g.shippedUnits);
      els.kpiShippedSub.textContent = `Отгрузок: ${g.shipmentsCount}`;
    }
    if (els.kpiNextDue) {
      if (g.nextDue?.date) {
        els.kpiNextDue.textContent = g.nextDue.date;
        els.kpiNextDueSub.textContent = `${fromCents(g.nextDue.amountCents)} ₽`;
      } else {
        els.kpiNextDue.textContent = '—';
        els.kpiNextDueSub.textContent = 'Нет';
      }
    }
  }

  function escapeHtml(s) {
    return String(s || '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function fileSafeName(s) {
    const base = String(s || 'client').trim() || 'client';
    return base
      .replaceAll(/[\u0000-\u001f\u007f]/g, '')
      .replaceAll(/[\\/:*?"<>|]/g, '_')
      .replaceAll(/\s+/g, ' ')
      .trim()
      .slice(0, 80);
  }

  function downloadTextFile({ name, text, mime }) {
    const blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }

  function formatMoneyCents(cents) {
    return `${fromCents(cents)} ₽`;
  }

  function renderClientReportHtml(clientId) {
    const client = getClient(clientId);
    if (!client) return null;
    const sum = computeClientSummary(clientId);
    const statement = buildClientStatementRows(clientId);
    const projects = getProjectsByClient(clientId).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));
    let clientShippedKnownCents = 0;
    let clientUnpricedShipments = 0;
    let clientUnpricedUnits = 0;

    for (const p of projects) {
      const defaultUnitPriceCents = p.unitPrice != null ? toCents(p.unitPrice) : null;
      const shipments = getShipmentsByProject(p.id);
      for (const s of shipments) {
        const units = Math.max(0, toInt(s.unitsQty) || 0);
        const unitPriceCents = s.unitPrice != null ? toCents(s.unitPrice) : defaultUnitPriceCents;
        if (unitPriceCents === null) {
          clientUnpricedShipments += 1;
          clientUnpricedUnits += units;
          continue;
        }
        clientShippedKnownCents += unitPriceCents * units;
      }
    }

    function projectSection(p) {
      const fin = computeProjectFinance(p);
      const shipments = getShipmentsByProject(p.id).slice().sort((a, b) => compareIso(a.date, b.date));
      const payments = getPaymentsByProject(p.id).slice().sort((a, b) => compareIso(a.date, b.date));
      const typeLabel = p.type === 'rebuild' ? 'Переделка из оборудования клиента' : 'Продажа';
      const statusLabel = (p.status || 'active') === 'active' ? 'Активен' : 'Закрыт';
      const defaultUnitPriceCents = p.unitPrice != null ? toCents(p.unitPrice) : null;
      let shippedUnitsTotal = 0;
      let shippedKnownCents = 0;
      let unpricedShipments = 0;
      let unpricedUnits = 0;

      const scheduleRows = (fin?.schedule || []).map(d => {
        const kind = d.kind === 'upfront' ? 'Предоплата' : 'Рассрочка';
        const status = d.status === 'paid' ? 'Оплачено' : (d.status === 'overdue' ? 'Просрочено' : 'К оплате');
        return `<tr>
          <td>${escapeHtml(d.date || '—')}</td>
          <td>${escapeHtml(kind)}</td>
          <td class="num">${formatMoneyCents(d.amountCents)}</td>
          <td class="num">${formatMoneyCents(d.paidCents)}</td>
          <td class="num">${formatMoneyCents(d.leftCents)}</td>
          <td>${escapeHtml(status)}</td>
        </tr>`;
      }).join('');

      const shipmentsRows = shipments.map(s => {
        const terminal = s.terminalNumber ? escapeHtml(s.terminalNumber) : '—';
        const units = toInt(s.unitsQty) || 0;
        shippedUnitsTotal += units;
        const unitPriceCents = s.unitPrice != null ? toCents(s.unitPrice) : defaultUnitPriceCents;
        const totalCents = unitPriceCents === null ? null : (unitPriceCents * units);
        if (totalCents === null) {
          unpricedShipments += 1;
          unpricedUnits += units;
        } else {
          shippedKnownCents += totalCents;
        }
        const unitPrice = s.unitPrice != null
          ? `${fromCents(toCents(s.unitPrice))} ₽`
          : (defaultUnitPriceCents !== null ? `${fromCents(defaultUnitPriceCents)} ₽ (по проекту)` : '—');
        const total = totalCents === null ? '—' : formatMoneyCents(totalCents);
        return `<tr>
          <td>${escapeHtml(s.date || '—')}</td>
          <td>${terminal}</td>
          <td class="num">${units}</td>
          <td class="num">${unitPrice}</td>
          <td class="num">${total}</td>
          <td>${escapeHtml(s.notes || '')}</td>
        </tr>`;
      }).join('');

      const shipmentsSummaryRow = shipments.length
        ? `<tr>
          <td colspan="2"><strong>Итого</strong></td>
          <td class="num"><strong>${shippedUnitsTotal}</strong></td>
          <td class="num"><span class="muted">${unpricedShipments ? 'Часть строк без цены' : '—'}</span></td>
          <td class="num"><strong>${formatMoneyCents(shippedKnownCents)}</strong></td>
          <td>${unpricedShipments ? `<span class="muted">Не оценено: ${unpricedShipments} отгр. / ${unpricedUnits} шт.</span>` : ''}</td>
        </tr>`
        : '';

      const paymentsRows = payments.map(pay => {
        const amount = formatMoneyCents(toCents(pay.amount));
        return `<tr>
          <td>${escapeHtml(pay.date || '—')}</td>
          <td class="num">${amount}</td>
          <td>${escapeHtml(pay.method || '')}</td>
          <td>${escapeHtml(pay.notes || '')}</td>
        </tr>`;
      }).join('');

      const finBlock = fin ? `
        <div class="grid">
          <div class="kpi"><div class="k">Отгружено</div><div class="v">${fin.shippedUnits}</div></div>
          <div class="kpi"><div class="k">К оплате</div><div class="v">${formatMoneyCents(fin.totalDueCents)}</div></div>
          <div class="kpi"><div class="k">Оплачено</div><div class="v">${formatMoneyCents(fin.paidTotalCents)}</div></div>
          <div class="kpi"><div class="k">Долг</div><div class="v">${formatMoneyCents(fin.totalDebtCents)}</div></div>
          <div class="kpi"><div class="k">Просрочено</div><div class="v">${formatMoneyCents(fin.overdueCents)}</div></div>
        </div>
      ` : `<div class="muted">Нет данных по финансам (возможно, не задана цена).</div>`;

      const warnNoPrice = fin?.unpricedShipments
        ? `<div class="warn">Внимание: отгрузок без цены: ${fin.unpricedShipments}. Для корректного графика укажите цену в проекте или в отгрузке.</div>`
        : '';

      return `
        <section class="card">
          <h2>${escapeHtml(p.name || 'Проект')}</h2>
          <div class="muted">${escapeHtml(typeLabel)} • ${escapeHtml(statusLabel)}</div>
          ${warnNoPrice}
          ${finBlock}

          <h3>Отгрузки</h3>
          <table>
            <thead><tr><th>Дата</th><th>Терминал</th><th class="num">Кол-во</th><th class="num">Цена</th><th class="num">Сумма</th><th>Комментарий</th></tr></thead>
            <tbody>${shipmentsRows ? `${shipmentsRows}${shipmentsSummaryRow}` : `<tr><td colspan="6" class="muted">Нет отгрузок</td></tr>`}</tbody>
          </table>

          <h3>Платежи</h3>
          <table>
            <thead><tr><th>Дата</th><th class="num">Сумма</th><th>Способ</th><th>Комментарий</th></tr></thead>
            <tbody>${paymentsRows || `<tr><td colspan="4" class="muted">Нет платежей</td></tr>`}</tbody>
          </table>

          <h3>График</h3>
          <table>
            <thead><tr><th>Дата</th><th>Тип</th><th class="num">Сумма</th><th class="num">Оплачено</th><th class="num">Остаток</th><th>Статус</th></tr></thead>
            <tbody>${scheduleRows || `<tr><td colspan="6" class="muted">Нет графика</td></tr>`}</tbody>
          </table>
        </section>
      `;
    }

    const projectListRows = projects.map(p => {
      const fin = computeProjectFinance(p);
      const statusLabel = (p.status || 'active') === 'active' ? 'Активен' : 'Закрыт';
      const debt = fin ? formatMoneyCents(fin.totalDebtCents) : '—';
      const overdue = fin ? formatMoneyCents(fin.overdueCents) : '—';
      const shipped = fin?.shippedUnits ?? 0;
      return `<tr>
        <td>${escapeHtml(p.name || '—')}</td>
        <td>${escapeHtml(statusLabel)}</td>
        <td class="num">${shipped}</td>
        <td class="num">${debt}</td>
        <td class="num">${overdue}</td>
      </tr>`;
    }).join('');

    const statementRows = statement.rows.map(r => {
      const isShipment = r.kind === 'shipment';
      const op = isShipment ? 'Отгрузка' : 'Поступление';
      const qty = isShipment ? String(r.units) : '—';
      const ship = isShipment
        ? (r.shipmentCents === null ? '—' : formatMoneyCents(r.shipmentCents))
        : '—';
      const pay = isShipment ? '—' : formatMoneyCents(r.paymentCents);
      const notes = [
        r.terminal ? `терм.: ${r.terminal}` : '',
        r.method ? `способ: ${r.method}` : '',
        r.notes || ''
      ].filter(Boolean).join(' • ');
      return `<tr>
        <td>${escapeHtml(r.date || '—')}</td>
        <td>${escapeHtml(op)}</td>
        <td>${escapeHtml(r.projectName || '—')}</td>
        <td class="num">${escapeHtml(qty)}</td>
        <td class="num">${ship}</td>
        <td class="num">${pay}</td>
        <td class="num">${formatMoneyCents(r.balanceCents)}</td>
        <td>${escapeHtml(notes)}</td>
      </tr>`;
    }).join('');

    const html = `<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Отчёт по клиенту — ${escapeHtml(client.name || '')}</title>
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;margin:20px;color:#0f172a;}
    h1{margin:0 0 6px 0;font-size:22px;}
    h2{margin:0 0 6px 0;font-size:18px;}
    h3{margin:14px 0 6px 0;font-size:14px;text-transform:uppercase;letter-spacing:.02em;color:#334155;}
    .muted{color:#64748b;font-size:12px;}
    .grid{display:grid;grid-template-columns:repeat(5,minmax(120px,1fr));gap:8px;margin:10px 0 6px 0;}
    .kpi{border:1px solid #e2e8f0;border-radius:10px;padding:10px;background:#fff;}
    .kpi .k{font-size:11px;color:#64748b;text-transform:uppercase;letter-spacing:.02em;}
    .kpi .v{font-size:16px;font-weight:700;margin-top:2px;}
    .card{border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin:12px 0;background:#fff;}
    table{width:100%;border-collapse:collapse;margin-top:6px;}
    th,td{border:1px solid #e2e8f0;padding:6px 8px;font-size:12px;vertical-align:top;}
    th{background:#f8fafc;text-align:left;}
    td.num, th.num{text-align:right;white-space:nowrap;}
    .warn{margin:8px 0;padding:8px 10px;border-radius:10px;border:1px solid rgba(255,193,7,.55);background:rgba(255,193,7,.14);color:#7a5d00;font-size:12px;}
    @media print{ body{margin:10mm;} .card{break-inside:avoid;} }
  </style>
</head>
<body>
  <h1>Отчёт по клиенту: ${escapeHtml(client.name || '—')}</h1>
  <div class="muted">Сформировано: ${escapeHtml(new Date().toLocaleString('ru-RU'))}</div>
  <div class="muted">Контакты: ${escapeHtml(client.contacts || '—')}</div>
  ${client.notes ? `<div class="muted">Заметки: ${escapeHtml(client.notes)}</div>` : ''}

  <div class="card">
    <h2>Сводка</h2>
    <div class="grid">
      <div class="kpi"><div class="k">Поступило денег</div><div class="v">${formatMoneyCents(sum.receivedCents)}</div></div>
      <div class="kpi"><div class="k">Отгружено установок</div><div class="v">${sum.shippedUnits}</div></div>
      <div class="kpi"><div class="k">К оплате всего</div><div class="v">${formatMoneyCents(sum.totalDueCents)}</div></div>
      <div class="kpi"><div class="k">Долг</div><div class="v">${formatMoneyCents(sum.debtCents)}</div></div>
      <div class="kpi"><div class="k">Просрочено</div><div class="v">${formatMoneyCents(sum.overdueCents)}</div></div>
    </div>
    <div class="muted">Сумма отгружено (по ценам отгрузок/проекта): ${formatMoneyCents(clientShippedKnownCents)}${clientUnpricedShipments ? ` • Не оценено: ${clientUnpricedShipments} отгр. / ${clientUnpricedUnits} шт.` : ''}</div>
    <div class="muted">Ближайший платёж: ${escapeHtml(sum.nextDue?.date || '—')} ${sum.nextDue?.date ? `(${formatMoneyCents(sum.nextDue.amountCents)})` : ''}</div>
  </div>

  <div class="card">
    <h2>Выписка По Датам</h2>
    <div class="muted">Операций: ${statement.rows.length} • Отгружено: ${statement.shippedUnits} шт. (${formatMoneyCents(statement.shippedKnownCents)}) • Поступило: ${formatMoneyCents(statement.paidCents)} • Баланс: ${formatMoneyCents(statement.balanceCents)}${statement.unpricedShipments ? ` • Без цены: ${statement.unpricedShipments} отгр. / ${statement.unpricedUnits} шт.` : ''}</div>
    <table>
      <thead><tr><th>Дата</th><th>Операция</th><th>Проект</th><th class="num">Кол-во</th><th class="num">Сумма отгрузки</th><th class="num">Поступило</th><th class="num">Баланс</th><th>Комментарий</th></tr></thead>
      <tbody>${statementRows || `<tr><td colspan="8" class="muted">Операций нет</td></tr>`}</tbody>
    </table>
  </div>

  <div class="card">
    <h2>Проекты</h2>
    <table>
      <thead><tr><th>Проект</th><th>Статус</th><th class="num">Отгружено</th><th class="num">Долг</th><th class="num">Просрочка</th></tr></thead>
      <tbody>${projectListRows || `<tr><td colspan="5" class="muted">Нет проектов</td></tr>`}</tbody>
    </table>
  </div>

  ${projects.map(projectSection).join('')}
</body>
</html>`;

    return html;
  }

  function exportClientReportHtml(clientId) {
    const client = getClient(clientId);
    const html = renderClientReportHtml(clientId);
    if (!client || !html) return;
    const name = `client_report_${fileSafeName(client.name)}_${todayIso()}.html`;
    downloadTextFile({ name, text: html, mime: 'text/html;charset=utf-8' });
  }

  function exportClientReportCsv(clientId) {
    const client = getClient(clientId);
    if (!client) return;
    const sum = computeClientSummary(clientId);
    const statement = buildClientStatementRows(clientId);
    const projects = getProjectsByClient(clientId).slice();

    const headers = ['section', 'client', 'project', 'date', 'terminal', 'qty', 'unit_price', 'amount', 'method', 'notes', 'status', 'debt', 'overdue', 'next_due_date', 'next_due_amount'];
    const out = [headers.join(',')];

    function row(obj) {
      const cols = headers.map(h => `"${String(obj[h] ?? '').replaceAll('"', '""')}"`);
      out.push(cols.join(','));
    }

    row({
      section: 'summary',
      client: client.name || '',
      amount: (sum.receivedCents / 100).toFixed(2),
      qty: String(sum.shippedUnits),
      debt: (sum.debtCents / 100).toFixed(2),
      overdue: (sum.overdueCents / 100).toFixed(2),
      next_due_date: sum.nextDue?.date || '',
      next_due_amount: sum.nextDue?.amountCents ? (sum.nextDue.amountCents / 100).toFixed(2) : ''
    });

    for (const st of statement.rows) {
      const isShipment = st.kind === 'shipment';
      const shipmentAmount = isShipment && st.shipmentCents !== null ? (st.shipmentCents / 100).toFixed(2) : '';
      const paymentAmount = !isShipment ? (st.paymentCents / 100).toFixed(2) : '';
      const amount = shipmentAmount || paymentAmount;
      row({
        section: 'statement',
        client: client.name || '',
        project: st.projectName || '',
        date: st.date || '',
        terminal: st.terminal || '',
        qty: isShipment ? String(st.units) : '',
        unit_price: isShipment && st.unitPriceCents !== null ? (st.unitPriceCents / 100).toFixed(2) : '',
        amount,
        method: st.method || '',
        notes: st.notes || '',
        status: isShipment ? 'shipment' : 'payment',
        debt: (st.balanceCents / 100).toFixed(2)
      });
    }

    for (const p of projects) {
      const fin = computeProjectFinance(p);
      row({
        section: 'project',
        client: client.name || '',
        project: p.name || '',
        status: p.status || 'active',
        qty: String(fin?.shippedUnits ?? ''),
        amount: fin ? (fin.totalDueCents / 100).toFixed(2) : '',
        debt: fin ? (fin.totalDebtCents / 100).toFixed(2) : '',
        overdue: fin ? (fin.overdueCents / 100).toFixed(2) : '',
        next_due_date: fin?.nextDue?.date || '',
        next_due_amount: fin?.nextDue?.amountCents ? (fin.nextDue.amountCents / 100).toFixed(2) : ''
      });

      const shipments = getShipmentsByProject(p.id);
      for (const s of shipments) {
        const units = toInt(s.unitsQty) || 0;
        const unitPriceValue = s.unitPrice != null ? toNumber(s.unitPrice) : toNumber(p.unitPrice);
        const unitPriceCents = unitPriceValue != null ? toCents(unitPriceValue) : null;
        const totalCents = unitPriceCents === null ? null : (unitPriceCents * units);
        row({
          section: 'shipment',
          client: client.name || '',
          project: p.name || '',
          date: s.date || '',
          terminal: s.terminalNumber || '',
          qty: String(units),
          unit_price: unitPriceValue != null ? Number(unitPriceValue).toFixed(2) : '',
          amount: totalCents !== null ? (totalCents / 100).toFixed(2) : '',
          notes: s.notes || ''
        });
      }

      const payments = getPaymentsByProject(p.id);
      for (const pay of payments) {
        row({
          section: 'payment',
          client: client.name || '',
          project: p.name || '',
          date: pay.date || '',
          amount: (toCents(pay.amount) / 100).toFixed(2),
          method: pay.method || '',
          notes: pay.notes || ''
        });
      }
    }

    const name = `client_report_${fileSafeName(client.name)}_${todayIso()}.csv`;
    downloadTextFile({ name, text: out.join('\n'), mime: 'text/csv;charset=utf-8' });
  }

  function renderClientList() {
    const search = String(els.clientSearch.value || '').trim().toLowerCase();
    const quick = els.clientQuickFilter?.value || 'all';
    const sort = els.clientSort?.value || 'name';
    const clients = (state.ledger?.clients || []).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'ru'));
    const preFiltered = search
      ? clients.filter(c => `${c.name || ''} ${c.contacts || ''} ${c.notes || ''} ${(c.tags || []).join(' ')}`.toLowerCase().includes(search))
      : clients;

    const enriched = preFiltered.map(c => ({ client: c, sum: computeClientSummary(c.id) }));

    const filtered = enriched.filter(({ sum }) => {
      if (quick === 'debt') return sum.debtCents > 0;
      if (quick === 'overdue') return sum.overdueCents > 0;
      return true;
    });

    filtered.sort((a, b) => {
      if (sort === 'debt_desc') return (b.sum.debtCents - a.sum.debtCents) || String(a.client.name || '').localeCompare(String(b.client.name || ''), 'ru');
      if (sort === 'overdue_desc') return (b.sum.overdueCents - a.sum.overdueCents) || String(a.client.name || '').localeCompare(String(b.client.name || ''), 'ru');
      if (sort === 'next_due') {
        const ad = a.sum.nextDue?.date || '9999-99-99';
        const bd = b.sum.nextDue?.date || '9999-99-99';
        return compareIso(ad, bd) || (b.sum.debtCents - a.sum.debtCents);
      }
      return String(a.client.name || '').localeCompare(String(b.client.name || ''), 'ru');
    });

    const html = filtered.map(({ client, sum }) => {
      const active = client.id === state.selectedClientId;
      const name = escapeHtml(client.name || 'Без названия');
      const sub = escapeHtml(client.contacts || '');
      const debt = sum.debtCents > 0 ? `<span class="credit-pill credit-pill--warn"><i class="bi bi-receipt"></i>${fromCents(sum.debtCents)} ₽</span>` : '';
      const overdue = sum.overdueCents > 0 ? `<span class="credit-pill credit-pill--danger"><i class="bi bi-exclamation-triangle"></i>${fromCents(sum.overdueCents)} ₽</span>` : '';
      const nextDue = sum.nextDue?.date ? `<span class="credit-pill"><i class="bi bi-calendar-event"></i>${escapeHtml(sum.nextDue.date)}</span>` : '';
      const meta = (debt || overdue || nextDue)
        ? `<div class="credit-client-meta">${debt}${overdue}${nextDue}</div>`
        : '';
      return `
        <button type="button" class="list-group-item list-group-item-action ${active ? 'active' : ''}"
          data-action="select-client" data-client-id="${escapeHtml(client.id)}" role="option" aria-selected="${active}">
          <div class="d-flex justify-content-between align-items-center gap-2">
            <div class="text-truncate">${name}</div>
          </div>
          ${sub ? `<div class="small ${active ? 'text-white-50' : 'text-muted'} text-truncate">${sub}</div>` : ''}
          ${meta}
        </button>
      `;
    }).join('');

    els.clientList.innerHTML = html || `<div class="p-3 text-muted">Клиентов не найдено.</div>`;
  }

  function showClientPanel(show) {
    els.clientPanel.classList.toggle('d-none', !show);
    els.emptyState.classList.toggle('d-none', show);
  }

  function showProjectPanel(show) {
    els.projectPanel.classList.toggle('d-none', !show);
  }

  function renderClientDetail() {
    const client = getClient(state.selectedClientId);
    if (!client) {
      showClientPanel(false);
      showProjectPanel(false);
      return;
    }
    showClientPanel(true);

    safeSetValue(els.clientNameInput, client.name || '');
    safeSetValue(els.clientContactsInput, client.contacts || '');
    safeSetValue(els.clientNotesInput, client.notes || '');
    safeSetValue(els.clientTagsInput, Array.isArray(client.tags) ? client.tags.join(', ') : '');

    const sum = computeClientSummary(client.id);
    if (els.clientTotalReceived) {
      els.clientTotalReceived.textContent = `${fromCents(sum.receivedCents)} ₽`;
      els.clientTotalReceivedSub.textContent = sum.paidScheduledCents < sum.receivedCents
        ? `По графику: ${fromCents(sum.paidScheduledCents)} ₽`
        : `По графику: ${fromCents(sum.paidScheduledCents)} ₽`;
    }
    if (els.clientTotalShipped) {
      els.clientTotalShipped.textContent = String(sum.shippedUnits);
      els.clientTotalShippedSub.textContent = `Проектов: ${sum.projectsCount} (активных: ${sum.activeProjects})`;
    }
    if (els.clientDebt) {
      els.clientDebt.textContent = `${fromCents(sum.debtCents)} ₽`;
      els.clientOverdue.textContent = `Просрочено: ${fromCents(sum.overdueCents)} ₽`;
      els.clientOverdue.classList.toggle('text-danger', sum.overdueCents > 0);
    }
    if (els.clientNextDue) {
      if (sum.nextDue?.date) {
        els.clientNextDue.textContent = escapeHtml(sum.nextDue.date);
        els.clientNextDueSub.textContent = `${fromCents(sum.nextDue.amountCents)} ₽`;
      } else {
        els.clientNextDue.textContent = '—';
        els.clientNextDueSub.textContent = 'Нет';
      }
    }
    if (els.clientMetaContact) {
      const contact = client.contacts ? escapeHtml(client.contacts) : 'Контакты не указаны';
      els.clientMetaContact.innerHTML = `<i class="bi bi-telephone me-1"></i>${contact}`;
    }
    if (els.clientMetaTags) {
      const tags = Array.isArray(client.tags) ? client.tags.filter(Boolean) : [];
      els.clientMetaTags.innerHTML = `<i class="bi bi-tags me-1"></i>${tags.length ? escapeHtml(tags.join(', ')) : 'Теги не заданы'}`;
    }
    if (els.clientMetaNextDue) {
      if (sum.nextDue?.date) {
        els.clientMetaNextDue.innerHTML = `<i class="bi bi-calendar-event me-1"></i>${escapeHtml(sum.nextDue.date)} • ${fromCents(sum.nextDue.amountCents)} ₽`;
      } else {
        els.clientMetaNextDue.innerHTML = `<i class="bi bi-calendar-event me-1"></i>Ближайших платежей нет`;
      }
    }

    const projects = getProjectsByClient(client.id)
      .slice()
      .sort((a, b) => compareIso(b.createdAt, a.createdAt));

    const rows = projects.map(p => {
      const fin = computeProjectFinance(p);
      const shipped = fin ? fin.shippedUnits : 0;
      const debt = fin ? fin.totalDebtCents : 0;
      const overdue = fin ? fin.overdueCents : 0;
      const nextDue = fin?.nextDue?.date ? `${escapeHtml(fin.nextDue.date)} (${fromCents(fin.nextDue.amountCents)} ₽)` : '<span class="text-muted">—</span>';
      const typeLabel = p.type === 'rebuild' ? 'Переделка' : 'Продажа';
      const active = p.id === state.selectedProjectId;
      const statusLabel = (p.status || 'active') === 'active' ? 'Активен' : 'Закрыт';
      const rowClass = overdue > 0 ? 'row-overdue' : '';
      return `
        <tr class="${active ? 'table-primary' : ''} ${rowClass}">
          <td class="text-truncate">${escapeHtml(p.name || 'Без названия')}</td>
          <td>
            <div>${escapeHtml(typeLabel)}</div>
            <div class="status-pill status-${escapeHtml(p.status || 'active')}">${escapeHtml(statusLabel)}</div>
          </td>
          <td>${shipped}</td>
          <td>${fromCents(debt)} ₽</td>
          <td class="${overdue > 0 ? 'text-danger' : ''}">${fromCents(overdue)} ₽</td>
          <td>${nextDue}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-secondary" data-action="select-project" data-project-id="${escapeHtml(p.id)}">Открыть</button>
          </td>
        </tr>
      `;
    }).join('');

    els.clientProjectsTbody.innerHTML = rows || `<tr><td colspan="7" class="text-muted">Нет проектов. Создайте первый проект.</td></tr>`;
    renderClientSchedule(client.id);
    renderClientStatement(client.id);

    if (state.selectedProjectId && !projects.some(p => p.id === state.selectedProjectId)) {
      state.selectedProjectId = null;
    }

    renderProjectDetail();
  }

  function renderClientSchedule(clientId) {
    if (!els.clientScheduleTbody || !els.clientScheduleMeta) return;
    const projects = getProjectsByClient(clientId);
    const rows = [];
    let totalPlanned = 0;
    let totalPaid = 0;
    let totalLeft = 0;
    let totalOverdue = 0;

    for (const p of projects) {
      const fin = computeProjectFinance(p);
      if (!fin) continue;
      for (const d of (fin.schedule || [])) {
        if (!d || !d.amountCents) continue;
        const left = Math.max(0, d.leftCents || 0);
        rows.push({
          date: d.date || '',
          projectId: p.id,
          projectName: p.name || 'Без названия',
          kind: d.kind || 'installment',
          amountCents: d.amountCents || 0,
          paidCents: d.paidCents || 0,
          leftCents: left,
          status: d.status || 'due'
        });
        totalPlanned += d.amountCents || 0;
        totalPaid += d.paidCents || 0;
        totalLeft += left;
        if (d.status === 'overdue') totalOverdue += left;
      }
    }

    rows.sort((a, b) => compareIso(a.date, b.date) || String(a.projectName).localeCompare(String(b.projectName), 'ru'));

    const html = rows.map(r => {
      const kindLabel = r.kind === 'upfront' ? 'Предоплата' : 'Рассрочка';
      const statusLabel = r.status === 'paid' ? 'Оплачено' : (r.status === 'overdue' ? 'Просрочено' : 'К оплате');
      const statusClass = r.status === 'paid' ? 'text-success' : (r.status === 'overdue' ? 'text-danger' : 'text-muted');
      const rowClass = r.status === 'overdue' ? 'row-overdue' : '';
      return `
        <tr class="${rowClass}">
          <td>${escapeHtml(r.date || '—')}</td>
          <td class="text-truncate">${escapeHtml(r.projectName)}</td>
          <td>${escapeHtml(kindLabel)}</td>
          <td>${fromCents(r.amountCents)} ₽</td>
          <td>${fromCents(r.paidCents)} ₽</td>
          <td>${fromCents(r.leftCents)} ₽</td>
          <td class="${statusClass}">${escapeHtml(statusLabel)}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-secondary" data-action="select-project" data-project-id="${escapeHtml(r.projectId)}">Открыть</button>
          </td>
        </tr>
      `;
    }).join('');

    els.clientScheduleTbody.innerHTML = html || `<tr><td colspan="8" class="text-muted">Нет строк графика. Добавьте отгрузки и условия рассрочки.</td></tr>`;
    if (!rows.length) {
      els.clientScheduleMeta.textContent = 'График пуст';
      return;
    }
    const paidPct = totalPlanned > 0 ? Math.round((Math.min(totalPaid, totalPlanned) / totalPlanned) * 1000) / 10 : 0;
    els.clientScheduleMeta.textContent = `Строк: ${rows.length} • Погашено: ${paidPct.toFixed(1)}% • Остаток: ${fromCents(totalLeft)} ₽ • Просрочено: ${fromCents(totalOverdue)} ₽`;
  }

  function renderClientStatement(clientId) {
    if (!els.clientStatementTbody || !els.clientStatementMeta) return;
    const s = buildClientStatementRows(clientId);

    const html = s.rows.map(r => {
      const isShipment = r.kind === 'shipment';
      const op = isShipment ? 'Отгрузка' : 'Поступление';
      const qty = isShipment ? String(r.units) : '<span class="text-muted">—</span>';
      const shippedSum = isShipment
        ? (r.shipmentCents === null ? '<span class="text-muted">—</span>' : `${fromCents(r.shipmentCents)} ₽`)
        : '<span class="text-muted">—</span>';
      const paymentSum = isShipment
        ? '<span class="text-muted">—</span>'
        : `${fromCents(r.paymentCents)} ₽`;
      const balanceClass = r.balanceCents > 0 ? 'text-danger' : 'text-success';
      const noteParts = [];
      if (r.terminal) noteParts.push(`терм.: ${r.terminal}`);
      if (r.method) noteParts.push(`способ: ${r.method}`);
      if (r.notes) noteParts.push(r.notes);
      const notes = noteParts.join(' • ');
      return `
        <tr>
          <td>${escapeHtml(r.date || '—')}</td>
          <td>${escapeHtml(op)}</td>
          <td class="text-truncate">${escapeHtml(r.projectName)}</td>
          <td>${qty}</td>
          <td>${shippedSum}</td>
          <td>${paymentSum}</td>
          <td class="${balanceClass}">${fromCents(r.balanceCents)} ₽</td>
          <td class="text-truncate">${escapeHtml(notes)}</td>
        </tr>
      `;
    }).join('');

    els.clientStatementTbody.innerHTML = html || `<tr><td colspan="8" class="text-muted">Операций пока нет.</td></tr>`;
    if (!s.rows.length) {
      els.clientStatementMeta.textContent = 'Операций нет';
      return;
    }
    els.clientStatementMeta.textContent = `Операций: ${s.rows.length} • Отгружено: ${s.shippedUnits} шт. (${fromCents(s.shippedKnownCents)} ₽) • Поступило: ${fromCents(s.paidCents)} ₽ • Баланс: ${fromCents(s.balanceCents)} ₽`;
    if (s.unpricedShipments > 0) {
      els.clientStatementMeta.textContent += ` • Без цены: ${s.unpricedShipments} отгр. / ${s.unpricedUnits} шт.`;
    }
  }

  function renderProjectDetail() {
    const project = getProject(state.selectedProjectId);
    if (!project) {
      showProjectPanel(false);
      return;
    }
    showProjectPanel(true);

    safeSetValue(els.projectNameInput, project.name || '');
    safeSetValue(els.projectTypeSelect, project.type || 'sale');
    safeSetValue(els.projectCurrencySelect, project.currency || 'RUB');
    safeSetValue(els.projectUnitPriceInput, project.unitPrice != null ? String(project.unitPrice) : '');
    safeSetValue(els.projectUpfrontPctInput, project.upfrontPct != null ? String(project.upfrontPct) : '60');
    safeSetValue(els.projectCreditMonthsInput, project.creditMonths != null ? String(project.creditMonths) : '6');
    safeSetValue(els.projectStatusSelect, project.status || 'active');
    safeSetValue(els.projectNotesInput, project.notes || '');

    const fin = computeProjectFinance(project);
    els.projShippedUnits.textContent = String(fin?.shippedUnits ?? '—');
    els.projShippedSub.textContent = fin?.unpricedShipments ? `Установок (факт) • Без цены: ${fin.unpricedShipments}` : 'Установок (факт)';
    els.projTotalDue.textContent = fin ? `${fromCents(fin.totalDueCents)} ₽` : '—';
    els.projTotalDueSub.textContent = 'Предоплата + рассрочка';
    els.projTotalPaid.textContent = fin ? `${fromCents(fin.paidTotalCents)} ₽` : '—';
    els.projTotalPaidSub.textContent = 'Распределено по графику';
    els.projDebt.textContent = fin ? `${fromCents(fin.totalDebtCents)} ₽` : '—';
    els.projOverdue.textContent = fin ? `Просрочено: ${fromCents(fin.overdueCents)} ₽` : '—';

    renderSchedule(fin);
    renderDebtProgress(fin);
    renderShipments(project);
    renderPayments(project);
    renderEquipment(project);

    try { if (window.TableResizer && typeof window.TableResizer.applyAll === 'function') window.TableResizer.applyAll(); } catch (_) {}
  }

  function renderSchedule(fin) {
    if (!fin) {
      els.scheduleTbody.innerHTML = `<tr><td colspan="6" class="text-muted">Нет данных.</td></tr>`;
      return;
    }
    if (!fin.schedule.length && fin.unpricedShipments) {
      els.scheduleTbody.innerHTML = `<tr><td colspan="6" class="text-muted">Добавьте цену в проект или в отгрузки, чтобы построить график.</td></tr>`;
      return;
    }
    const rows = fin.schedule.map(d => {
      const kind = d.kind === 'upfront' ? 'Предоплата' : 'Рассрочка';
      const statusLabel = d.status === 'paid' ? 'Оплачено' : (d.status === 'overdue' ? 'Просрочено' : 'К оплате');
      const statusClass = d.status === 'paid' ? 'text-success' : (d.status === 'overdue' ? 'text-danger' : 'text-muted');
      return `
        <tr>
          <td>${escapeHtml(d.date || '—')}</td>
          <td>${escapeHtml(kind)}</td>
          <td>${fromCents(d.amountCents)} ₽</td>
          <td>${fromCents(d.paidCents)} ₽</td>
          <td>${fromCents(d.leftCents)} ₽</td>
          <td class="${statusClass}">${escapeHtml(statusLabel)}</td>
        </tr>
      `;
    }).join('');
    els.scheduleTbody.innerHTML = rows || `<tr><td colspan="6" class="text-muted">Нет графика.</td></tr>`;
  }

  function renderDebtProgress(fin) {
    if (!els.projDebtProgressBar || !els.projDebtProgressMeta || !els.projDebtProgressTbody) return;
    if (!fin) {
      els.projDebtProgressBar.style.width = '0%';
      els.projDebtProgressMeta.textContent = 'Нет данных.';
      els.projDebtProgressTbody.innerHTML = `<tr><td colspan="4" class="text-muted">Нет данных.</td></tr>`;
      return;
    }

    const total = Math.max(0, fin.totalDueCents || 0);
    const paid = Math.max(0, Math.min(fin.paidTotalCents || 0, total));
    const debt = Math.max(0, fin.totalDebtCents || 0);
    const pct = total > 0 ? Math.round((paid / total) * 1000) / 10 : 0;
    const pctSafe = Math.max(0, Math.min(100, pct));
    els.projDebtProgressBar.style.width = `${pctSafe}%`;

    let meta = `Погашено: ${pctSafe.toFixed(1)}% • ${fromCents(paid)} ₽ из ${fromCents(total)} ₽ • Остаток: ${fromCents(debt)} ₽`;
    if (fin.unpricedShipments) meta += ` • Без цены: ${fin.unpricedShipments} отгр.`;
    els.projDebtProgressMeta.textContent = meta;

    if (!fin.schedule.length) {
      if (fin.unpricedShipments) {
        els.projDebtProgressTbody.innerHTML = `<tr><td colspan="4" class="text-muted">Укажите цену в проекте или в отгрузках, чтобы построить прогресс.</td></tr>`;
      } else {
        els.projDebtProgressTbody.innerHTML = `<tr><td colspan="4" class="text-muted">Нет графика для расчета прогресса.</td></tr>`;
      }
      return;
    }

    let cumulativePlan = 0;
    let cumulativePaid = 0;
    const rows = fin.schedule.map(d => {
      cumulativePlan += Math.max(0, d.amountCents || 0);
      cumulativePaid += Math.max(0, d.paidCents || 0);
      if (cumulativePaid > cumulativePlan) cumulativePaid = cumulativePlan;
      const left = Math.max(0, cumulativePlan - cumulativePaid);
      return `
        <tr>
          <td>${escapeHtml(d.date || '—')}</td>
          <td>${fromCents(cumulativePlan)} ₽</td>
          <td>${fromCents(cumulativePaid)} ₽</td>
          <td>${fromCents(left)} ₽</td>
        </tr>
      `;
    }).join('');

    els.projDebtProgressTbody.innerHTML = rows || `<tr><td colspan="4" class="text-muted">Нет графика.</td></tr>`;
  }

  function renderShipments(project) {
    const shipments = getShipmentsByProject(project.id)
      .slice()
      .sort((a, b) => compareIso(b.date, a.date));

    const unitPriceCentsDefault = project.unitPrice != null ? toCents(project.unitPrice) : null;

    const rows = shipments.map(s => {
      const units = toInt(s.unitsQty) || 0;
      const unitPriceCents = s.unitPrice != null ? toCents(s.unitPrice) : unitPriceCentsDefault;
      const total = unitPriceCents === null ? null : (units * unitPriceCents);
      const priceCell = s.unitPrice != null
        ? `${fromCents(toCents(s.unitPrice))} ₽`
        : (unitPriceCentsDefault === null ? '<span class="text-muted">—</span>' : '<span class="text-muted">по умолчанию</span>');
      const totalCell = total === null ? '<span class="text-muted">—</span>' : `${fromCents(total)} ₽`;
      const terminalCell = s.terminalNumber ? escapeHtml(s.terminalNumber) : '<span class="text-muted">—</span>';
      return `
        <tr>
          <td>${escapeHtml(s.date || '—')}</td>
          <td class="text-truncate">${terminalCell}</td>
          <td>${units}</td>
          <td>${priceCell}</td>
          <td>${totalCell}</td>
          <td class="text-end">
            <div class="d-flex gap-2 justify-content-end flex-wrap">
              <button class="btn btn-sm btn-outline-secondary" data-action="edit-shipment" data-id="${escapeHtml(s.id)}">Редактировать</button>
              <button class="btn btn-sm btn-outline-danger" data-action="delete-shipment" data-id="${escapeHtml(s.id)}">Удалить</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    els.shipmentsTbody.innerHTML = rows || `<tr><td colspan="6" class="text-muted">Отгрузок пока нет.</td></tr>`;
  }

  function renderPayments(project) {
    const payments = getPaymentsByProject(project.id)
      .slice()
      .sort((a, b) => compareIso(b.date, a.date));

    const rows = payments.map(p => `
      <tr>
        <td>${escapeHtml(p.date || '—')}</td>
        <td>${fromCents(toCents(p.amount))} ₽</td>
        <td class="text-truncate">${escapeHtml(p.method || '')}</td>
        <td class="text-truncate">${escapeHtml(p.notes || '')}</td>
        <td class="text-end">
          <div class="d-flex gap-2 justify-content-end flex-wrap">
            <button class="btn btn-sm btn-outline-secondary" data-action="edit-payment" data-id="${escapeHtml(p.id)}">Редактировать</button>
            <button class="btn btn-sm btn-outline-danger" data-action="delete-payment" data-id="${escapeHtml(p.id)}">Удалить</button>
          </div>
        </td>
      </tr>
    `).join('');

    els.paymentsTbody.innerHTML = rows || `<tr><td colspan="5" class="text-muted">Платежей пока нет.</td></tr>`;
  }

  function renderEquipment(project) {
    const show = project.type === 'rebuild';
    els.equipmentHint.classList.toggle('d-none', !show);

    const bom = Array.isArray(project.bom) ? project.bom : [];
    const bomRows = bom.map((row, idx) => `
      <tr>
        <td>
          <input class="form-control form-control-sm" data-action="bom-edit" data-index="${idx}" data-field="name"
            value="${escapeHtml(row.name || '')}" placeholder="Напр.: маленький Альфа">
        </td>
        <td class="credit-bom-qty">
          <input class="form-control form-control-sm" data-action="bom-edit" data-index="${idx}" data-field="qtyPerUnit"
            type="number" step="1" min="0" value="${escapeHtml(row.qtyPerUnit ?? '')}">
        </td>
        <td class="text-end">
          <button class="btn btn-sm btn-outline-danger" data-action="bom-delete" data-index="${idx}">Удалить</button>
        </td>
      </tr>
    `).join('');
    els.bomTbody.innerHTML = bomRows || `<tr><td colspan="3" class="text-muted">Добавьте состав установки.</td></tr>`;

    const receipts = getReceiptsByProject(project.id)
      .slice()
      .sort((a, b) => compareIso(b.date, a.date));

    const receiptsRows = receipts.map(r => `
      <tr>
        <td>${escapeHtml(r.date || '—')}</td>
        <td class="text-truncate">${escapeHtml(r.itemName || '')}</td>
        <td>${toInt(r.qty) || 0}</td>
        <td class="text-truncate">${escapeHtml(r.notes || '')}</td>
        <td class="text-end">
          <div class="d-flex gap-2 justify-content-end flex-wrap">
            <button class="btn btn-sm btn-outline-secondary" data-action="edit-receipt" data-id="${escapeHtml(r.id)}">Редактировать</button>
            <button class="btn btn-sm btn-outline-danger" data-action="delete-receipt" data-id="${escapeHtml(r.id)}">Удалить</button>
          </div>
        </td>
      </tr>
    `).join('');
    els.receiptsTbody.innerHTML = receiptsRows || `<tr><td colspan="5" class="text-muted">Поступлений пока нет.</td></tr>`;

    renderProjectBomStats(project);
  }

  function renderLedgerMeta() {
    els.ledgerMeta.textContent = ledgerMetaText();
  }

  function getLastTerminalNumberForProject(projectId) {
    const shipments = getShipmentsByProject(projectId)
      .slice()
      .sort((a, b) => compareIso(b.date, a.date));
    for (const s of shipments) {
      const t = String(s.terminalNumber || '').trim();
      if (t) return t;
    }
    return '';
  }

  function buildReportsRows() {
    const projects = (state.ledger?.projects || []).slice();
    return projects.map(p => {
      const client = getClient(p.clientId);
      const fin = computeProjectFinance(p);
      return {
        project: p,
        client,
        fin,
        lastTerminal: getLastTerminalNumberForProject(p.id)
      };
    });
  }

  function buildDetailedReportPayments(baseRows, search) {
    const searchNeedle = String(search || '').trim().toLowerCase();
    const allowedProjects = new Set(baseRows.map(r => r.project?.id).filter(Boolean));

    const rows = [];
    for (const p of (state.ledger?.payments || [])) {
      if (!allowedProjects.has(p.projectId)) continue;
      const project = getProject(p.projectId);
      if (!project) continue;
      const client = getClient(project.clientId);
      const amountCents = toCents(p.amount);
      const candidate = {
        date: p.date || '',
        clientName: client?.name || '—',
        projectName: project.name || '—',
        amountCents,
        method: p.method || '',
        notes: p.notes || '',
        createdAt: p.createdAt || ''
      };
      const hay = `${candidate.date} ${candidate.clientName} ${candidate.projectName} ${candidate.method} ${candidate.notes} ${amountCents / 100}`.toLowerCase();
      if (searchNeedle && !hay.includes(searchNeedle)) continue;
      rows.push(candidate);
    }

    rows.sort((a, b) => compareIso(b.date, a.date) || compareIso(b.createdAt, a.createdAt));
    return rows;
  }

  function buildDetailedReportShipments(baseRows, search) {
    const searchNeedle = String(search || '').trim().toLowerCase();
    const allowedProjects = new Set(baseRows.map(r => r.project?.id).filter(Boolean));

    const rows = [];
    for (const s of (state.ledger?.shipments || [])) {
      if (!allowedProjects.has(s.projectId)) continue;
      const project = getProject(s.projectId);
      if (!project) continue;
      const client = getClient(project.clientId);
      const units = Math.max(0, toInt(s.unitsQty) || 0);
      const defaultUnitPriceCents = project.unitPrice != null ? toCents(project.unitPrice) : null;
      const explicitUnitPriceCents = s.unitPrice != null ? toCents(s.unitPrice) : null;
      const usedUnitPriceCents = explicitUnitPriceCents !== null ? explicitUnitPriceCents : defaultUnitPriceCents;
      const totalCents = usedUnitPriceCents === null ? null : (usedUnitPriceCents * units);
      const candidate = {
        date: s.date || '',
        clientName: client?.name || '—',
        projectName: project.name || '—',
        terminal: s.terminalNumber || '',
        units,
        explicitUnitPriceCents,
        usedUnitPriceCents,
        totalCents,
        notes: s.notes || '',
        createdAt: s.createdAt || ''
      };
      const hay = `${candidate.date} ${candidate.clientName} ${candidate.projectName} ${candidate.terminal} ${candidate.notes} ${candidate.units}`.toLowerCase();
      if (searchNeedle && !hay.includes(searchNeedle)) continue;
      rows.push(candidate);
    }

    rows.sort((a, b) => compareIso(b.date, a.date) || compareIso(b.createdAt, a.createdAt));
    return rows;
  }

  function renderReportPayments(baseRows, search, limit) {
    if (!els.reportsPaymentsTbody) return;
    const rows = buildDetailedReportPayments(baseRows, search);
    const sliced = rows.slice(0, limit);
    const html = sliced.map(r => `
      <tr>
        <td>${escapeHtml(r.date || '—')}</td>
        <td class="text-truncate">${escapeHtml(r.clientName)}</td>
        <td class="text-truncate">${escapeHtml(r.projectName)}</td>
        <td>${fromCents(r.amountCents)} ₽</td>
        <td class="text-truncate">${escapeHtml(r.method || '—')}</td>
        <td class="text-truncate">${escapeHtml(r.notes || '')}</td>
      </tr>
    `).join('');
    els.reportsPaymentsTbody.innerHTML = html || `<tr><td colspan="6" class="text-muted">Поступлений не найдено.</td></tr>`;
    if (els.reportsPaymentsMeta) {
      els.reportsPaymentsMeta.textContent = `Показано: ${sliced.length} из ${rows.length}`;
    }
  }

  function renderReportShipmentsByDate(baseRows, search, limit) {
    if (!els.reportsShipmentsByDateTbody) return;
    const rows = buildDetailedReportShipments(baseRows, search);
    const grouped = new Map();

    for (const s of rows) {
      const key = s.date || '—';
      if (!grouped.has(key)) grouped.set(key, { date: key, shipments: 0, units: 0, amountCents: 0, unpriced: 0 });
      const g = grouped.get(key);
      g.shipments += 1;
      g.units += s.units;
      if (s.totalCents === null) g.unpriced += 1;
      else g.amountCents += s.totalCents;
    }

    const groupedRows = Array.from(grouped.values())
      .sort((a, b) => compareIso(b.date === '—' ? '' : b.date, a.date === '—' ? '' : a.date));
    const sliced = groupedRows.slice(0, limit);

    const html = sliced.map(r => {
      const amountText = `${fromCents(r.amountCents)} ₽`;
      const amountNote = r.unpriced > 0 ? `<div class="small text-muted">без цены: ${r.unpriced}</div>` : '';
      return `
        <tr>
          <td>${escapeHtml(r.date)}</td>
          <td>${r.shipments}</td>
          <td>${r.units}</td>
          <td>${amountText}${amountNote}</td>
        </tr>
      `;
    }).join('');

    els.reportsShipmentsByDateTbody.innerHTML = html || `<tr><td colspan="4" class="text-muted">Нет данных по отгрузкам.</td></tr>`;
    if (els.reportsShipmentsByDateMeta) {
      const totalShipments = groupedRows.reduce((sum, r) => sum + r.shipments, 0);
      els.reportsShipmentsByDateMeta.textContent = `Дат: ${sliced.length} из ${groupedRows.length} • Отгрузок: ${totalShipments}`;
    }
  }

  function renderReportShipments(baseRows, search, limit) {
    if (!els.reportsShipmentsTbody) return;
    const rows = buildDetailedReportShipments(baseRows, search);
    const sliced = rows.slice(0, limit);

    const html = sliced.map(r => {
      const terminal = r.terminal ? escapeHtml(r.terminal) : '<span class="text-muted">—</span>';
      const price = r.explicitUnitPriceCents !== null
        ? `${fromCents(r.explicitUnitPriceCents)} ₽`
        : (r.usedUnitPriceCents !== null ? '<span class="text-muted">по проекту</span>' : '<span class="text-muted">—</span>');
      const total = r.totalCents === null ? '<span class="text-muted">—</span>' : `${fromCents(r.totalCents)} ₽`;
      return `
        <tr>
          <td>${escapeHtml(r.date || '—')}</td>
          <td class="text-truncate">${escapeHtml(r.clientName)}</td>
          <td class="text-truncate">${escapeHtml(r.projectName)}</td>
          <td class="text-truncate">${terminal}</td>
          <td>${r.units}</td>
          <td>${price}</td>
          <td>${total}</td>
          <td class="text-truncate">${escapeHtml(r.notes || '')}</td>
        </tr>
      `;
    }).join('');

    els.reportsShipmentsTbody.innerHTML = html || `<tr><td colspan="8" class="text-muted">Отгрузок не найдено.</td></tr>`;
    if (els.reportsShipmentsMeta) {
      els.reportsShipmentsMeta.textContent = `Показано: ${sliced.length} из ${rows.length}`;
    }
  }

  function buildOwedClientRows(search) {
    const searchNeedle = String(search || '').trim().toLowerCase();
    const grouped = new Map();

    for (const r of buildReportsRows()) {
      const fin = r.fin;
      const project = r.project;
      if (!fin || !project) continue;
      if ((project.status || 'active') !== 'active') continue;

      const paid = Math.max(0, fin.paymentsTotalCents || 0);
      const due = Math.max(0, fin.totalDueCents || 0);
      const advance = Math.max(0, paid - due);
      if (advance <= 0) continue;

      const client = r.client || getClient(project.clientId);
      const key = project.clientId || client?.id || project.id;
      if (!grouped.has(key)) {
        grouped.set(key, {
          clientId: project.clientId || client?.id || '',
          clientName: client?.name || '—',
          contacts: client?.contacts || '',
          projectNames: [],
          projectsCount: 0,
          paidCents: 0,
          dueCents: 0,
          advanceCents: 0,
          shippedUnits: 0,
          leadProjectId: project.id,
          leadAdvanceCents: advance
        });
      }

      const g = grouped.get(key);
      g.projectsCount += 1;
      g.projectNames.push(project.name || 'Без названия');
      g.paidCents += paid;
      g.dueCents += due;
      g.advanceCents += advance;
      g.shippedUnits += Math.max(0, fin.shippedUnits || 0);
      if (advance > g.leadAdvanceCents) {
        g.leadAdvanceCents = advance;
        g.leadProjectId = project.id;
      }
    }

    let rows = Array.from(grouped.values());
    if (searchNeedle) {
      rows = rows.filter(r => {
        const hay = `${r.clientName} ${r.contacts} ${r.projectNames.join(' ')}`.toLowerCase();
        return hay.includes(searchNeedle);
      });
    }
    rows.sort((a, b) => (b.advanceCents - a.advanceCents) || String(a.clientName).localeCompare(String(b.clientName), 'ru'));
    return rows;
  }

  function renderReportsOwed(search, limit) {
    if (!els.reportsOwedTbody) return;
    const rows = buildOwedClientRows(search);
    const sliced = rows.slice(0, limit);

    const html = sliced.map(r => {
      const projectsText = r.projectNames.slice(0, 3).join(', ');
      const projectsMore = r.projectNames.length > 3 ? ` +${r.projectNames.length - 3}` : '';
      return `
        <tr>
          <td class="text-truncate">${escapeHtml(r.clientName)}</td>
          <td>
            <div>${r.projectsCount}</div>
            <div class="small text-muted text-truncate">${escapeHtml(projectsText)}${escapeHtml(projectsMore)}</div>
          </td>
          <td>${fromCents(r.paidCents)} ₽</td>
          <td>${fromCents(r.dueCents)} ₽</td>
          <td class="text-danger"><strong>${fromCents(r.advanceCents)} ₽</strong></td>
          <td>${r.shippedUnits}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-secondary" data-action="open-from-report" data-client-id="${escapeHtml(r.clientId)}" data-project-id="${escapeHtml(r.leadProjectId)}">Открыть</button>
          </td>
        </tr>
      `;
    }).join('');

    els.reportsOwedTbody.innerHTML = html || `<tr><td colspan="7" class="text-muted">Нет клиентов с незакрытым авансом.</td></tr>`;

    if (els.reportsOwedMeta) {
      const totalAdvance = rows.reduce((sum, r) => sum + r.advanceCents, 0);
      els.reportsOwedMeta.textContent = `Клиентов: ${rows.length} • Наш долг: ${fromCents(totalAdvance)} ₽ • Показано: ${sliced.length}`;
    }
  }

  function renderReports() {
    if (!els.reportsTbody) return;
    renderReportsSummary();
    const search = String(els.reportsSearch.value || '').trim().toLowerCase();
    const show = els.reportsShow.value || 'all';
    const status = els.reportsStatus.value || 'any';
    const sort = els.reportsSort.value || 'debt_desc';
    const limit = Math.max(1, toInt(els.reportsLimit.value) || 100);

    const baseRows = buildReportsRows()
      .filter(r => {
        const fin = r.fin;
        const debt = fin?.totalDebtCents || 0;
        const overdue = fin?.overdueCents || 0;
        if (show === 'debt' && debt <= 0) return false;
        if (show === 'overdue' && overdue <= 0) return false;
        if (status !== 'any' && (r.project.status || 'active') !== status) return false;
        return true;
      });

    const rows = baseRows
      .filter(r => {
        if (!search) return true;
        const hay = `${r.client?.name || ''} ${r.client?.contacts || ''} ${r.project?.name || ''} ${r.project?.notes || ''} ${r.lastTerminal || ''}`.toLowerCase();
        return hay.includes(search);
      });

    rows.sort((a, b) => {
      const af = a.fin;
      const bf = b.fin;
      const adebt = af?.totalDebtCents || 0;
      const bdebt = bf?.totalDebtCents || 0;
      const aov = af?.overdueCents || 0;
      const bov = bf?.overdueCents || 0;
      const anext = af?.nextDue?.date || '9999-99-99';
      const bnext = bf?.nextDue?.date || '9999-99-99';
      if (sort === 'overdue_desc') return (bov - aov) || (bdebt - adebt);
      if (sort === 'next_due') return compareIso(anext, bnext) || (bdebt - adebt);
      if (sort === 'client') return String(a.client?.name || '').localeCompare(String(b.client?.name || ''), 'ru');
      return (bdebt - adebt) || (bov - aov);
    });

    const sliced = rows.slice(0, limit);

    const html = sliced.map(r => {
      const fin = r.fin;
      const clientName = escapeHtml(r.client?.name || '—');
      const projectName = escapeHtml(r.project?.name || '—');
      const statusLabel = (r.project.status || 'active') === 'active' ? 'Активен' : 'Закрыт';
      const shipped = fin?.shippedUnits ?? 0;
      const totalDue = fin ? `${fromCents(fin.totalDueCents)} ₽` : '<span class="text-muted">—</span>';
      const paid = fin ? `${fromCents(fin.paidTotalCents)} ₽` : '<span class="text-muted">—</span>';
      const debt = fin ? `${fromCents(fin.totalDebtCents)} ₽` : '<span class="text-muted">—</span>';
      const overdue = fin ? `${fromCents(fin.overdueCents)} ₽` : '<span class="text-muted">—</span>';
      const overdueClass = (fin?.overdueCents || 0) > 0 ? 'text-danger' : '';
      const nextDue = fin?.nextDue?.date ? `${escapeHtml(fin.nextDue.date)} (${fromCents(fin.nextDue.amountCents)} ₽)` : '<span class="text-muted">—</span>';
      const rowClass = (fin?.overdueCents || 0) > 0 ? 'row-overdue' : '';
      return `
        <tr class="${rowClass}">
          <td class="text-truncate">${clientName}</td>
          <td class="text-truncate">${projectName}</td>
          <td>${escapeHtml(statusLabel)}</td>
          <td>${shipped}</td>
          <td>${totalDue}</td>
          <td>${paid}</td>
          <td>${debt}</td>
          <td class="${overdueClass}">${overdue}</td>
          <td>${nextDue}</td>
          <td class="text-end">
            <button class="btn btn-sm btn-outline-secondary" data-action="open-from-report" data-client-id="${escapeHtml(r.project.clientId)}" data-project-id="${escapeHtml(r.project.id)}">Открыть</button>
          </td>
        </tr>
      `;
    }).join('');

    els.reportsTbody.innerHTML = html || `<tr><td colspan="10" class="text-muted">Нет строк по текущим фильтрам.</td></tr>`;
    renderReportPayments(baseRows, search, limit);
    renderReportShipmentsByDate(baseRows, search, limit);
    renderReportShipments(baseRows, search, limit);
    renderReportsOwed(search, limit);
  }

  function renderReportsSummary() {
    if (!els.reportsTotalReceived) return;
    const g = computeGlobalSummary();
    els.reportsTotalReceived.textContent = `${fromCents(g.receivedCents)} ₽`;
    els.reportsTotalReceivedSub.textContent = `Платежей: ${g.paymentsCount}`;
    els.reportsTotalShipped.textContent = String(g.shippedUnits);
    els.reportsTotalShippedSub.textContent = `Отгрузок: ${g.shipmentsCount}`;
    els.reportsTotalDue.textContent = `${fromCents(g.totalDueCents)} ₽`;
    els.reportsTotalDueSub.textContent = 'Предоплата + рассрочка';
    els.reportsTotalDebt.textContent = `${fromCents(g.debtCents)} ₽`;
    els.reportsTotalDebtSub.textContent = 'Остаток к оплате';
    els.reportsTotalOverdue.textContent = `${fromCents(g.overdueCents)} ₽`;
    els.reportsTotalOverdueSub.textContent = 'Просрочено';
    els.reportsActiveProjects.textContent = String(g.activeProjects);
    els.reportsActiveProjectsSub.textContent = 'Активные проекты';
  }

  function exportReportsCsv() {
    const rows = buildReportsRows();
    const headers = ['client', 'contacts', 'project', 'status', 'shipped_units', 'total_due', 'paid', 'debt', 'overdue', 'next_due_date', 'next_due_amount', 'last_terminal'];
    const out = [headers.join(',')];
    for (const r of rows) {
      const fin = r.fin;
      const nextDate = fin?.nextDue?.date || '';
      const nextAmount = fin?.nextDue?.amountCents ? (fin.nextDue.amountCents / 100).toFixed(2) : '';
      const cols = [
        r.client?.name || '',
        r.client?.contacts || '',
        r.project?.name || '',
        r.project?.status || 'active',
        String(fin?.shippedUnits ?? ''),
        fin ? (fin.totalDueCents / 100).toFixed(2) : '',
        fin ? (fin.paidTotalCents / 100).toFixed(2) : '',
        fin ? (fin.totalDebtCents / 100).toFixed(2) : '',
        fin ? (fin.overdueCents / 100).toFixed(2) : '',
        nextDate,
        nextAmount,
        r.lastTerminal || ''
      ].map(v => `"${String(v).replaceAll('"', '""')}"`);
      out.push(cols.join(','));
    }
    const blob = new Blob([out.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `credit_reports_${todayIso()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function renderAll() {
    renderLedgerMeta();
    renderSaveBadge();
    renderKPIs();
    renderClientList();
    renderClientDetail();
    renderReports();
    try { if (window.TableResizer && typeof window.TableResizer.applyAll === 'function') window.TableResizer.applyAll(); } catch (_) {}
  }

  function addClient({ name, contacts, notes }) {
    const client = {
      id: uid('client'),
      name: String(name || '').trim() || 'Новый клиент',
      contacts: String(contacts || '').trim() || '',
      notes: String(notes || '').trim() || '',
      tags: [],
      createdAt: new Date().toISOString()
    };
    state.ledger.clients.unshift(client);
    state.selectedClientId = client.id;
    state.selectedProjectId = null;
    setDirty(true);
    renderAll();
  }

  function deleteClient(clientId) {
    const client = getClient(clientId);
    if (!client) return;
    if (!confirm(`Удалить клиента "${client.name || 'Без названия'}" и все его данные?`)) return;

    const projectIds = new Set(getProjectsByClient(clientId).map(p => p.id));
    state.ledger.clients = state.ledger.clients.filter(c => c.id !== clientId);
    state.ledger.projects = state.ledger.projects.filter(p => p.clientId !== clientId);
    state.ledger.shipments = state.ledger.shipments.filter(s => !projectIds.has(s.projectId));
    state.ledger.payments = state.ledger.payments.filter(p => !projectIds.has(p.projectId));
    state.ledger.equipmentReceipts = state.ledger.equipmentReceipts.filter(r => !projectIds.has(r.projectId));

    state.selectedClientId = null;
    state.selectedProjectId = null;
    setDirty(true);
    renderAll();
  }

  function addProject(clientId, payload) {
    const project = {
      id: uid('project'),
      clientId,
      name: String(payload.name || '').trim() || 'Новый проект',
      type: payload.type || 'sale',
      status: payload.status || 'active',
      currency: 'RUB',
      unitPrice: toNumber(payload.unitPrice),
      upfrontPct: normalizePct(payload.upfrontPct, 60),
      creditMonths: Math.max(1, toInt(payload.creditMonths) || 6),
      notes: String(payload.notes || '').trim() || '',
      bom: [],
      createdAt: new Date().toISOString()
    };
    state.ledger.projects.unshift(project);
    state.selectedProjectId = project.id;
    setDirty(true);
    renderAll();
  }

  function deleteProject(projectId) {
    const project = getProject(projectId);
    if (!project) return;
    if (!confirm(`Удалить проект "${project.name || 'Без названия'}"?`)) return;

    state.ledger.projects = state.ledger.projects.filter(p => p.id !== projectId);
    state.ledger.shipments = state.ledger.shipments.filter(s => s.projectId !== projectId);
    state.ledger.payments = state.ledger.payments.filter(p => p.projectId !== projectId);
    state.ledger.equipmentReceipts = state.ledger.equipmentReceipts.filter(r => r.projectId !== projectId);

    if (state.selectedProjectId === projectId) state.selectedProjectId = null;
    setDirty(true);
    renderAll();
  }

  function addShipment(projectId, payload) {
    const shipment = {
      id: uid('ship'),
      projectId,
      date: payload.date || todayIso(),
      terminalNumber: String(payload.terminalNumber || '').trim() || null,
      unitsQty: Math.max(1, toInt(payload.unitsQty) || 1),
      unitPrice: toNumber(payload.unitPrice),
      notes: String(payload.notes || '').trim() || '',
      createdAt: new Date().toISOString()
    };
    state.ledger.shipments.unshift(shipment);
    setDirty(true);
    renderAll();
  }

  function updateShipment(shipmentId, payload) {
    const shipment = state.ledger.shipments.find(s => s.id === shipmentId);
    if (!shipment) return;
    shipment.date = payload.date || shipment.date || todayIso();
    shipment.terminalNumber = String(payload.terminalNumber || '').trim() || null;
    shipment.unitsQty = Math.max(1, toInt(payload.unitsQty) || 1);
    shipment.unitPrice = toNumber(payload.unitPrice);
    shipment.notes = String(payload.notes || '').trim() || '';
    setDirty(true);
    renderAll();
  }

  function deleteShipment(shipmentId) {
    const shipment = state.ledger.shipments.find(s => s.id === shipmentId);
    if (!shipment) return;
    if (!confirm('Удалить отгрузку?')) return;
    state.ledger.shipments = state.ledger.shipments.filter(s => s.id !== shipmentId);
    setDirty(true);
    renderAll();
  }

  function addPayment(projectId, payload) {
    const payment = {
      id: uid('pay'),
      projectId,
      date: payload.date || todayIso(),
      amount: Math.max(0, toNumber(payload.amount) || 0),
      method: String(payload.method || '').trim() || '',
      notes: String(payload.notes || '').trim() || '',
      createdAt: new Date().toISOString()
    };
    state.ledger.payments.unshift(payment);
    setDirty(true);
    renderAll();
  }

  function updatePayment(paymentId, payload) {
    const payment = state.ledger.payments.find(p => p.id === paymentId);
    if (!payment) return;
    payment.date = payload.date || payment.date || todayIso();
    payment.amount = Math.max(0, toNumber(payload.amount) || 0);
    payment.method = String(payload.method || '').trim() || '';
    payment.notes = String(payload.notes || '').trim() || '';
    setDirty(true);
    renderAll();
  }

  function deletePayment(paymentId) {
    const payment = state.ledger.payments.find(p => p.id === paymentId);
    if (!payment) return;
    if (!confirm('Удалить платеж?')) return;
    state.ledger.payments = state.ledger.payments.filter(p => p.id !== paymentId);
    setDirty(true);
    renderAll();
  }

  function addReceipt(projectId, payload) {
    const receipt = {
      id: uid('rec'),
      projectId,
      date: payload.date || todayIso(),
      itemName: String(payload.itemName || '').trim() || '',
      qty: Math.max(1, toInt(payload.qty) || 1),
      notes: String(payload.notes || '').trim() || '',
      createdAt: new Date().toISOString()
    };
    state.ledger.equipmentReceipts.unshift(receipt);
    setDirty(true);
    renderAll();
  }

  function updateReceipt(receiptId, payload) {
    const receipt = state.ledger.equipmentReceipts.find(r => r.id === receiptId);
    if (!receipt) return;
    receipt.date = payload.date || receipt.date || todayIso();
    receipt.itemName = String(payload.itemName || '').trim() || '';
    receipt.qty = Math.max(1, toInt(payload.qty) || 1);
    receipt.notes = String(payload.notes || '').trim() || '';
    setDirty(true);
    renderAll();
  }

  function deleteReceipt(receiptId) {
    const receipt = state.ledger.equipmentReceipts.find(r => r.id === receiptId);
    if (!receipt) return;
    if (!confirm('Удалить поступление?')) return;
    state.ledger.equipmentReceipts = state.ledger.equipmentReceipts.filter(r => r.id !== receiptId);
    setDirty(true);
    renderAll();
  }

  function ensureProjectBom(project) {
    if (!project.bom || !Array.isArray(project.bom)) project.bom = [];
  }

  function addBomRow(projectId) {
    const project = getProject(projectId);
    if (!project) return;
    ensureProjectBom(project);
    project.bom.push({ name: '', qtyPerUnit: 0 });
    setDirty(true);
    renderAll();
  }

  function updateBomRow(projectId, index, field, value) {
    const project = getProject(projectId);
    if (!project) return;
    ensureProjectBom(project);
    const row = project.bom[index];
    if (!row) return;
    if (field === 'name') row.name = String(value || '');
    if (field === 'qtyPerUnit') row.qtyPerUnit = Math.max(0, toInt(value) || 0);
    setDirty(true);
    renderAll();
  }

  function updateBomRowInline(projectId, index, field, value) {
    const project = getProject(projectId);
    if (!project) return;
    ensureProjectBom(project);
    const row = project.bom[index];
    if (!row) return;
    if (field === 'name') row.name = String(value || '');
    if (field === 'qtyPerUnit') row.qtyPerUnit = Math.max(0, toInt(value) || 0);
    setDirty(true);
    renderProjectBomStats(project);
    if (typeof state.autoSave === 'function') state.autoSave();
  }

  function deleteBomRow(projectId, index) {
    const project = getProject(projectId);
    if (!project) return;
    ensureProjectBom(project);
    project.bom.splice(index, 1);
    setDirty(true);
    renderAll();
  }

  async function saveLedger() {
    if (!state.ledger || state.saving) return;
    state.saving = true;
    renderSaveBadge();
    try {
      const saved = await apiPut(state.ledger);
      state.ledger = saved;
      setDirty(false);
      renderLedgerMeta();
      renderSaveBadge('Сохранено');
    } catch (e) {
      const isConflict = e?.code === 'rev_conflict';
      const msg = isConflict
        ? 'Конфликт версии. Кто-то уже сохранил данные. Обновите страницу и повторите.'
        : (e?.message || 'Ошибка сохранения');
      alert(msg);
      setDirty(true);
      renderSaveBadge('Ошибка сохранения');
    } finally {
      state.saving = false;
      renderSaveBadge();
    }
  }

  function exportLedger() {
    window.location.href = `${API_BASE}/export`;
  }

  async function importLedgerFromFile(file, { force } = {}) {
    const text = await file.text();
    const json = JSON.parse(text);
    state.saving = true;
    renderSaveBadge('Импорт…');
    try {
      const saved = await apiImport(json, { force });
      state.ledger = saved;
      state.selectedClientId = state.ledger.clients?.[0]?.id || null;
      state.selectedProjectId = null;
      setDirty(false);
      renderAll();
      alert('Импорт выполнен.');
    } catch (e) {
      const msg = e?.message || 'Ошибка импорта';
      alert(msg);
      renderSaveBadge('Ошибка импорта');
    } finally {
      state.saving = false;
      renderSaveBadge();
    }
  }

  function bindTopActions() {
    els.saveBtn.addEventListener('click', () => saveLedger());
    els.exportBtn.addEventListener('click', () => exportLedger());
    els.importBtn.addEventListener('click', () => {
      els.importFileInput.value = '';
      els.importForceCheckbox.checked = false;
      bootstrap.Modal.getOrCreateInstance(els.importModal).show();
    });
    els.importConfirmBtn.addEventListener('click', async () => {
      const file = els.importFileInput.files?.[0];
      if (!file) return alert('Выберите файл JSON.');
      const force = els.importForceCheckbox.checked;
      bootstrap.Modal.getOrCreateInstance(els.importModal).hide();
      await importLedgerFromFile(file, { force });
    });

    els.addClientBtn.addEventListener('click', () => {
      els.modalClientName.value = '';
      els.modalClientContacts.value = '';
      els.modalClientNotes.value = '';
      bootstrap.Modal.getOrCreateInstance(els.clientModal).show();
      setTimeout(() => els.modalClientName.focus(), 50);
    });
    els.modalCreateClientBtn.addEventListener('click', () => {
      const name = els.modalClientName.value;
      addClient({ name, contacts: els.modalClientContacts.value, notes: els.modalClientNotes.value });
      bootstrap.Modal.getOrCreateInstance(els.clientModal).hide();
    });

    els.clientSearch.addEventListener('input', () => renderClientList());
    els.clientQuickFilter?.addEventListener('change', () => renderClientList());
    els.clientSort?.addEventListener('change', () => renderClientList());
  }

  function bindClientProjectActions() {
    document.addEventListener('click', (ev) => {
      const el = ev.target.closest('[data-action]');
      if (!el) return;
      const action = el.getAttribute('data-action');
      if (action === 'select-client') {
        state.selectedClientId = el.getAttribute('data-client-id');
        state.selectedProjectId = null;
        renderAll();
        return;
      }
      if (action === 'select-project') {
        state.selectedProjectId = el.getAttribute('data-project-id');
        renderAll();
        openProjectFinanceTab();
        return;
      }
      if (action === 'open-from-report') {
        state.selectedClientId = el.getAttribute('data-client-id');
        state.selectedProjectId = el.getAttribute('data-project-id');
        const clientsTab = document.querySelector('#tab-clients-btn');
        if (clientsTab) bootstrap.Tab.getOrCreateInstance(clientsTab).show();
        renderAll();
        openProjectFinanceTab();
        return;
      }
      if (action === 'delete-shipment') return deleteShipment(el.getAttribute('data-id'));
      if (action === 'delete-payment') return deletePayment(el.getAttribute('data-id'));
      if (action === 'delete-receipt') return deleteReceipt(el.getAttribute('data-id'));
      if (action === 'edit-shipment') return openEditShipment(el.getAttribute('data-id'));
      if (action === 'edit-payment') return openEditPayment(el.getAttribute('data-id'));
      if (action === 'edit-receipt') return openEditReceipt(el.getAttribute('data-id'));
      if (action === 'bom-delete') return deleteBomRow(state.selectedProjectId, Number(el.getAttribute('data-index')));
    });

    document.addEventListener('input', (ev) => {
      const el = ev.target;
      if (el?.getAttribute?.('data-action') !== 'bom-edit') return;
      const index = Number(el.getAttribute('data-index'));
      const field = el.getAttribute('data-field');
      updateBomRowInline(state.selectedProjectId, index, field, el.value);
    });

    els.deleteClientBtn.addEventListener('click', () => deleteClient(state.selectedClientId));
    els.clientReportHtmlBtn?.addEventListener('click', () => exportClientReportHtml(state.selectedClientId));
    els.clientReportCsvBtn?.addEventListener('click', () => exportClientReportCsv(state.selectedClientId));
    els.addProjectBtn.addEventListener('click', () => {
      if (!state.selectedClientId) return;
      els.modalProjectName.value = '';
      els.modalProjectType.value = 'sale';
      els.modalProjectUnitPrice.value = '';
      els.modalProjectUpfrontPct.value = '60';
      els.modalProjectCreditMonths.value = '6';
      els.modalProjectStatus.value = 'active';
      els.modalProjectNotes.value = '';
      bootstrap.Modal.getOrCreateInstance(els.projectModal).show();
    });
    els.modalCreateProjectBtn.addEventListener('click', () => {
      if (!state.selectedClientId) return;
      addProject(state.selectedClientId, {
        name: els.modalProjectName.value,
        type: els.modalProjectType.value,
        unitPrice: els.modalProjectUnitPrice.value,
        upfrontPct: els.modalProjectUpfrontPct.value,
        creditMonths: els.modalProjectCreditMonths.value,
        status: els.modalProjectStatus.value,
        notes: els.modalProjectNotes.value
      });
      bootstrap.Modal.getOrCreateInstance(els.projectModal).hide();
    });

    els.deleteProjectBtn.addEventListener('click', () => deleteProject(state.selectedProjectId));

    els.addShipmentBtn.addEventListener('click', () => {
      if (!state.selectedProjectId) return;
      state.editing.shipmentId = null;
      els.modalShipmentDate.value = todayIso();
      els.modalShipmentTerminal.value = '';
      els.modalShipmentUnits.value = '1';
      els.modalShipmentUnitPrice.value = '';
      els.modalShipmentNotes.value = '';
      setShipmentModalMode('create');
      bootstrap.Modal.getOrCreateInstance(els.shipmentModal).show();
    });
    els.modalCreateShipmentBtn.addEventListener('click', () => {
      if (!state.selectedProjectId) return;
      const payload = {
        date: els.modalShipmentDate.value,
        terminalNumber: els.modalShipmentTerminal.value,
        unitsQty: els.modalShipmentUnits.value,
        unitPrice: els.modalShipmentUnitPrice.value,
        notes: els.modalShipmentNotes.value
      };
      if (state.editing.shipmentId) updateShipment(state.editing.shipmentId, payload);
      else addShipment(state.selectedProjectId, payload);
      bootstrap.Modal.getOrCreateInstance(els.shipmentModal).hide();
    });

    els.addPaymentBtn.addEventListener('click', () => {
      if (!state.selectedProjectId) return;
      state.editing.paymentId = null;
      els.modalPaymentDate.value = todayIso();
      els.modalPaymentAmount.value = '';
      els.modalPaymentMethod.value = '';
      els.modalPaymentNotes.value = '';
      setPaymentModalMode('create');
      bootstrap.Modal.getOrCreateInstance(els.paymentModal).show();
    });
    els.modalCreatePaymentBtn.addEventListener('click', () => {
      if (!state.selectedProjectId) return;
      const payload = {
        date: els.modalPaymentDate.value,
        amount: els.modalPaymentAmount.value,
        method: els.modalPaymentMethod.value,
        notes: els.modalPaymentNotes.value
      };
      if (state.editing.paymentId) updatePayment(state.editing.paymentId, payload);
      else addPayment(state.selectedProjectId, payload);
      bootstrap.Modal.getOrCreateInstance(els.paymentModal).hide();
    });

    els.addReceiptBtn.addEventListener('click', () => {
      if (!state.selectedProjectId) return;
      state.editing.receiptId = null;
      els.modalReceiptDate.value = todayIso();
      els.modalReceiptItem.value = '';
      els.modalReceiptQty.value = '1';
      els.modalReceiptNotes.value = '';
      setReceiptModalMode('create');
      bootstrap.Modal.getOrCreateInstance(els.receiptModal).show();
    });
    els.modalCreateReceiptBtn.addEventListener('click', () => {
      if (!state.selectedProjectId) return;
      const payload = {
        date: els.modalReceiptDate.value,
        itemName: els.modalReceiptItem.value,
        qty: els.modalReceiptQty.value,
        notes: els.modalReceiptNotes.value
      };
      if (state.editing.receiptId) updateReceipt(state.editing.receiptId, payload);
      else addReceipt(state.selectedProjectId, payload);
      bootstrap.Modal.getOrCreateInstance(els.receiptModal).hide();
    });

    els.addBomRowBtn.addEventListener('click', () => addBomRow(state.selectedProjectId));

    const onChange = () => {
      setDirty(true);
      if (typeof state.autoSave === 'function') state.autoSave();
    };

    for (const id of [
      'clientNameInput', 'clientContactsInput', 'clientNotesInput', 'clientTagsInput',
      'projectNameInput', 'projectTypeSelect', 'projectCurrencySelect', 'projectUnitPriceInput',
      'projectUpfrontPctInput', 'projectCreditMonthsInput', 'projectStatusSelect', 'projectNotesInput'
    ]) {
      $(id).addEventListener('input', () => onChange());
      $(id).addEventListener('change', () => onChange());
    }
  }

  function bindReportsActions() {
    const rerender = debounce(() => renderReports(), 150);
    els.reportsSearch?.addEventListener('input', () => rerender());
    els.reportsShow?.addEventListener('change', () => renderReports());
    els.reportsStatus?.addEventListener('change', () => renderReports());
    els.reportsSort?.addEventListener('change', () => renderReports());
    els.reportsLimit?.addEventListener('change', () => renderReports());
    els.reportsExportCsvBtn?.addEventListener('click', () => exportReportsCsv());
    els.reportsOpenOwedBtn?.addEventListener('click', () => {
      els.reportsOwedSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    els.reportsOpenPaymentsBtn?.addEventListener('click', () => {
      els.reportsPaymentsSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    els.reportsOpenShipmentsBtn?.addEventListener('click', () => {
      els.reportsShipmentsSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }

  function openProjectFinanceTab() {
    try {
      const btn = document.querySelector('#projectPanel [data-bs-target="#tab-finance"]');
      if (btn && window.bootstrap?.Tab) {
        bootstrap.Tab.getOrCreateInstance(btn).show();
      }
    } catch (_) {}
  }

  function debounce(fn, waitMs) {
    let t = null;
    return function (...args) {
      if (t) clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), waitMs);
    };
  }

  function setShipmentModalMode(mode) {
    const titleEl = els.shipmentModal?.querySelector?.('.modal-title');
    if (mode === 'edit') {
      if (titleEl) titleEl.textContent = 'Отгрузка (редактирование)';
      els.modalCreateShipmentBtn.textContent = 'Сохранить';
      return;
    }
    if (titleEl) titleEl.textContent = 'Отгрузка';
    els.modalCreateShipmentBtn.textContent = 'Добавить';
  }

  function setPaymentModalMode(mode) {
    const titleEl = els.paymentModal?.querySelector?.('.modal-title');
    if (mode === 'edit') {
      if (titleEl) titleEl.textContent = 'Платеж (редактирование)';
      els.modalCreatePaymentBtn.textContent = 'Сохранить';
      return;
    }
    if (titleEl) titleEl.textContent = 'Платеж';
    els.modalCreatePaymentBtn.textContent = 'Добавить';
  }

  function setReceiptModalMode(mode) {
    const titleEl = els.receiptModal?.querySelector?.('.modal-title');
    if (mode === 'edit') {
      if (titleEl) titleEl.textContent = 'Прием оборудования (редактирование)';
      els.modalCreateReceiptBtn.textContent = 'Сохранить';
      return;
    }
    if (titleEl) titleEl.textContent = 'Прием оборудования';
    els.modalCreateReceiptBtn.textContent = 'Добавить';
  }

  function openEditShipment(shipmentId) {
    const shipment = state.ledger?.shipments?.find(s => s.id === shipmentId);
    if (!shipment) return;
    state.editing.shipmentId = shipmentId;
    els.modalShipmentDate.value = shipment.date || todayIso();
    els.modalShipmentTerminal.value = shipment.terminalNumber || '';
    els.modalShipmentUnits.value = String(shipment.unitsQty ?? 1);
    els.modalShipmentUnitPrice.value = shipment.unitPrice != null ? String(shipment.unitPrice) : '';
    els.modalShipmentNotes.value = shipment.notes || '';
    setShipmentModalMode('edit');
    bootstrap.Modal.getOrCreateInstance(els.shipmentModal).show();
  }

  function openEditPayment(paymentId) {
    const payment = state.ledger?.payments?.find(p => p.id === paymentId);
    if (!payment) return;
    state.editing.paymentId = paymentId;
    els.modalPaymentDate.value = payment.date || todayIso();
    els.modalPaymentAmount.value = payment.amount != null ? String(payment.amount) : '';
    els.modalPaymentMethod.value = payment.method || '';
    els.modalPaymentNotes.value = payment.notes || '';
    setPaymentModalMode('edit');
    bootstrap.Modal.getOrCreateInstance(els.paymentModal).show();
  }

  function openEditReceipt(receiptId) {
    const receipt = state.ledger?.equipmentReceipts?.find(r => r.id === receiptId);
    if (!receipt) return;
    state.editing.receiptId = receiptId;
    els.modalReceiptDate.value = receipt.date || todayIso();
    els.modalReceiptItem.value = receipt.itemName || '';
    els.modalReceiptQty.value = String(receipt.qty ?? 1);
    els.modalReceiptNotes.value = receipt.notes || '';
    setReceiptModalMode('edit');
    bootstrap.Modal.getOrCreateInstance(els.receiptModal).show();
  }

  function syncClientInputsToState() {
    const client = getClient(state.selectedClientId);
    if (!client) return;
    client.name = String(els.clientNameInput.value || '').trim();
    client.contacts = String(els.clientContactsInput.value || '').trim();
    client.notes = String(els.clientNotesInput.value || '').trim();
    const tags = String(els.clientTagsInput.value || '').split(',').map(s => s.trim()).filter(Boolean);
    client.tags = tags;
  }

  function syncProjectInputsToState() {
    const project = getProject(state.selectedProjectId);
    if (!project) return;
    project.name = String(els.projectNameInput.value || '').trim();
    project.type = els.projectTypeSelect.value || 'sale';
    project.currency = els.projectCurrencySelect.value || 'RUB';
    project.unitPrice = toNumber(els.projectUnitPriceInput.value);
    project.upfrontPct = normalizePct(els.projectUpfrontPctInput.value, 60);
    project.creditMonths = Math.max(1, toInt(els.projectCreditMonthsInput.value) || 6);
    project.status = els.projectStatusSelect.value || 'active';
    project.notes = String(els.projectNotesInput.value || '').trim();
  }

  function bindStateSync() {
    const syncAll = () => {
      syncClientInputsToState();
      syncProjectInputsToState();
      renderKPIs();
      renderClientList();
      renderClientDetail();
    };

    document.addEventListener('input', (ev) => {
      const id = ev.target?.id;
      if (!id) return;
      if (id.startsWith('client') || id.startsWith('project')) syncAll();
    });
    document.addEventListener('change', (ev) => {
      const id = ev.target?.id;
      if (!id) return;
      if (id.startsWith('client') || id.startsWith('project')) syncAll();
    });
  }

  function safeSetValue(el, nextValue) {
    if (!el) return;
    if (document.activeElement === el) return;
    const v = String(nextValue ?? '');
    if (el.value !== v) el.value = v;
  }

  function bindUnloadGuard() {
    window.addEventListener('beforeunload', (ev) => {
      if (!state.dirty) return;
      ev.preventDefault();
      ev.returnValue = '';
    });
  }

  async function init() {
    Object.assign(els, {
      saveStatusBadge: $('saveStatusBadge'),
      saveBtn: $('saveBtn'),
      exportBtn: $('exportBtn'),
      importBtn: $('importBtn'),
      addClientBtn: $('addClientBtn'),
      clientSearch: $('clientSearch'),
      clientQuickFilter: $('clientQuickFilter'),
      clientSort: $('clientSort'),
      clientList: $('clientList'),
      ledgerMeta: $('ledgerMeta'),

      kpiClients: $('kpiClients'),
      kpiClientsSub: $('kpiClientsSub'),
      kpiProjects: $('kpiProjects'),
      kpiProjectsSub: $('kpiProjectsSub'),
      kpiDebt: $('kpiDebt'),
      kpiDebtSub: $('kpiDebtSub'),
      kpiOverdue: $('kpiOverdue'),
      kpiOverdueSub: $('kpiOverdueSub'),
      kpiReceived: $('kpiReceived'),
      kpiReceivedSub: $('kpiReceivedSub'),
      kpiShipped: $('kpiShipped'),
      kpiShippedSub: $('kpiShippedSub'),
      kpiNextDue: $('kpiNextDue'),
      kpiNextDueSub: $('kpiNextDueSub'),

      emptyState: $('emptyState'),
      clientPanel: $('clientPanel'),
      projectPanel: $('projectPanel'),

      clientNameInput: $('clientNameInput'),
      clientContactsInput: $('clientContactsInput'),
      clientNotesInput: $('clientNotesInput'),
      clientTagsInput: $('clientTagsInput'),
      deleteClientBtn: $('deleteClientBtn'),
      clientReportHtmlBtn: $('clientReportHtmlBtn'),
      clientReportCsvBtn: $('clientReportCsvBtn'),
      addProjectBtn: $('addProjectBtn'),
      clientProjectsTbody: $('clientProjectsTbody'),
      clientTotalReceived: $('clientTotalReceived'),
      clientTotalReceivedSub: $('clientTotalReceivedSub'),
      clientTotalShipped: $('clientTotalShipped'),
      clientTotalShippedSub: $('clientTotalShippedSub'),
      clientDebt: $('clientDebt'),
      clientOverdue: $('clientOverdue'),
      clientNextDue: $('clientNextDue'),
      clientNextDueSub: $('clientNextDueSub'),
      clientScheduleMeta: $('clientScheduleMeta'),
      clientScheduleTbody: $('clientScheduleTbody'),
      clientStatementMeta: $('clientStatementMeta'),
      clientStatementTbody: $('clientStatementTbody'),
      clientMetaBar: $('clientMetaBar'),
      clientMetaContact: $('clientMetaContact'),
      clientMetaTags: $('clientMetaTags'),
      clientMetaNextDue: $('clientMetaNextDue'),

      projectNameInput: $('projectNameInput'),
      projectTypeSelect: $('projectTypeSelect'),
      projectCurrencySelect: $('projectCurrencySelect'),
      projectUnitPriceInput: $('projectUnitPriceInput'),
      projectUpfrontPctInput: $('projectUpfrontPctInput'),
      projectCreditMonthsInput: $('projectCreditMonthsInput'),
      projectStatusSelect: $('projectStatusSelect'),
      projectNotesInput: $('projectNotesInput'),
      deleteProjectBtn: $('deleteProjectBtn'),

      projShippedUnits: $('projShippedUnits'),
      projShippedSub: $('projShippedSub'),
      projTotalDue: $('projTotalDue'),
      projTotalDueSub: $('projTotalDueSub'),
      projTotalPaid: $('projTotalPaid'),
      projTotalPaidSub: $('projTotalPaidSub'),
      projDebt: $('projDebt'),
      projOverdue: $('projOverdue'),
      projDebtProgressBar: $('projDebtProgressBar'),
      projDebtProgressMeta: $('projDebtProgressMeta'),
      projDebtProgressTbody: $('projDebtProgressTbody'),
      scheduleTbody: $('scheduleTbody'),
      shipmentsTbody: $('shipmentsTbody'),
      paymentsTbody: $('paymentsTbody'),
      receiptsTbody: $('receiptsTbody'),
      bomTbody: $('bomTbody'),
      bomStats: $('bomStats'),
      equipmentHint: $('equipmentHint'),
      addBomRowBtn: $('addBomRowBtn'),

      addShipmentBtn: $('addShipmentBtn'),
      addPaymentBtn: $('addPaymentBtn'),
      addReceiptBtn: $('addReceiptBtn'),

      clientModal: $('clientModal'),
      modalClientName: $('modalClientName'),
      modalClientContacts: $('modalClientContacts'),
      modalClientNotes: $('modalClientNotes'),
      modalCreateClientBtn: $('modalCreateClientBtn'),

      projectModal: $('projectModal'),
      modalProjectName: $('modalProjectName'),
      modalProjectType: $('modalProjectType'),
      modalProjectUnitPrice: $('modalProjectUnitPrice'),
      modalProjectUpfrontPct: $('modalProjectUpfrontPct'),
      modalProjectCreditMonths: $('modalProjectCreditMonths'),
      modalProjectStatus: $('modalProjectStatus'),
      modalProjectNotes: $('modalProjectNotes'),
      modalCreateProjectBtn: $('modalCreateProjectBtn'),

      shipmentModal: $('shipmentModal'),
      modalShipmentDate: $('modalShipmentDate'),
      modalShipmentTerminal: $('modalShipmentTerminal'),
      modalShipmentUnits: $('modalShipmentUnits'),
      modalShipmentUnitPrice: $('modalShipmentUnitPrice'),
      modalShipmentNotes: $('modalShipmentNotes'),
      modalCreateShipmentBtn: $('modalCreateShipmentBtn'),

      paymentModal: $('paymentModal'),
      modalPaymentDate: $('modalPaymentDate'),
      modalPaymentAmount: $('modalPaymentAmount'),
      modalPaymentMethod: $('modalPaymentMethod'),
      modalPaymentNotes: $('modalPaymentNotes'),
      modalCreatePaymentBtn: $('modalCreatePaymentBtn'),

      receiptModal: $('receiptModal'),
      modalReceiptDate: $('modalReceiptDate'),
      modalReceiptItem: $('modalReceiptItem'),
      modalReceiptQty: $('modalReceiptQty'),
      modalReceiptNotes: $('modalReceiptNotes'),
      modalCreateReceiptBtn: $('modalCreateReceiptBtn'),

      importModal: $('importModal'),
      importFileInput: $('importFileInput'),
      importForceCheckbox: $('importForceCheckbox'),
      importConfirmBtn: $('importConfirmBtn'),

      reportsSearch: $('reportsSearch'),
      reportsShow: $('reportsShow'),
      reportsStatus: $('reportsStatus'),
      reportsSort: $('reportsSort'),
      reportsLimit: $('reportsLimit'),
      reportsTbody: $('reportsTbody'),
      reportsExportCsvBtn: $('reportsExportCsvBtn'),
      reportsOpenOwedBtn: $('reportsOpenOwedBtn'),
      reportsOpenPaymentsBtn: $('reportsOpenPaymentsBtn'),
      reportsOpenShipmentsBtn: $('reportsOpenShipmentsBtn'),
      reportsOwedSection: $('reportsOwedSection'),
      reportsOwedMeta: $('reportsOwedMeta'),
      reportsOwedTbody: $('reportsOwedTbody'),
      reportsPaymentsSection: $('reportsPaymentsSection'),
      reportsPaymentsMeta: $('reportsPaymentsMeta'),
      reportsPaymentsTbody: $('reportsPaymentsTbody'),
      reportsShipmentsByDateMeta: $('reportsShipmentsByDateMeta'),
      reportsShipmentsByDateTbody: $('reportsShipmentsByDateTbody'),
      reportsShipmentsSection: $('reportsShipmentsSection'),
      reportsShipmentsMeta: $('reportsShipmentsMeta'),
      reportsShipmentsTbody: $('reportsShipmentsTbody'),
      reportsTotalReceived: $('reportsTotalReceived'),
      reportsTotalReceivedSub: $('reportsTotalReceivedSub'),
      reportsTotalShipped: $('reportsTotalShipped'),
      reportsTotalShippedSub: $('reportsTotalShippedSub'),
      reportsTotalDue: $('reportsTotalDue'),
      reportsTotalDueSub: $('reportsTotalDueSub'),
      reportsTotalDebt: $('reportsTotalDebt'),
      reportsTotalDebtSub: $('reportsTotalDebtSub'),
      reportsTotalOverdue: $('reportsTotalOverdue'),
      reportsTotalOverdueSub: $('reportsTotalOverdueSub'),
      reportsActiveProjects: $('reportsActiveProjects'),
      reportsActiveProjectsSub: $('reportsActiveProjectsSub')
    });

    renderSaveBadge();
    state.autoSave = debounce(() => {
      if (!state.dirty) return;
      saveLedger();
    }, 1200);

    bindTopActions();
    bindClientProjectActions();
    bindReportsActions();
    bindStateSync();
    bindUnloadGuard();

    try {
      state.ledger = await apiGet();
      state.lastLoadedAt = new Date().toISOString();
      state.selectedClientId = state.ledger.clients?.[0]?.id || null;
      state.selectedProjectId = null;
      setDirty(false);
      renderAll();
    } catch (e) {
      state.ledger = {
        schemaVersion: 1,
        rev: 0,
        updatedAt: null,
        clients: [],
        projects: [],
        equipmentReceipts: [],
        shipments: [],
        payments: []
      };
      state.selectedClientId = null;
      state.selectedProjectId = null;
      setDirty(true);
      renderAll();
      renderSaveBadge('API недоступен');
      alert('Не найден API /api/credit-ledger (404). Перезапустите сервер, чтобы применились новые роуты.');
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    init().catch(() => {});
  });
})();
