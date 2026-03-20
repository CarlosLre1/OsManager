// ============================================================
// storage.js — Camada de persistência com localStorage
// ============================================================
const Storage = (() => {
    const KEYS = {
        OS: 'osmanager_os',
        LOGS: 'osmanager_logs',
        USER: 'osmanager_user',
    };

    function get(key) {
        try {
            const raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    }

    function set(key, data) {
        try {
            localStorage.setItem(key, JSON.stringify(data));
            return true;
        } catch { return false; }
    }

    function getOS() { return get(KEYS.OS) || []; }
    function saveOS(list) { return set(KEYS.OS, list); }

    function getLogs() { return get(KEYS.LOGS) || []; }
    function saveLogs(list) { return set(KEYS.LOGS, list); }

    function getUser() { return get(KEYS.USER); }
    function saveUser(u) { return set(KEYS.USER, u); }
    function clearUser() { localStorage.removeItem(KEYS.USER); }

    return { getOS, saveOS, getLogs, saveLogs, getUser, saveUser, clearUser };
})();
// ============================================================
// logService.js — Registro de atividades
// ============================================================
const LogService = (() => {
    function add(osNumber, action) {
        const logs = Storage.getLogs();
        logs.unshift({
            id: Date.now(),
            osNumber: osNumber || '—',
            action,
            timestamp: new Date().toISOString(),
        });
        // Manter apenas os últimos 500 logs
        if (logs.length > 500) logs.splice(500);
        Storage.saveLogs(logs);
    }

    function getAll() { return Storage.getLogs(); }

    function getRecent(n = 10) { return Storage.getLogs().slice(0, n); }

    function clearLogs() {
        if (!confirm('Deseja realmente limpar todos os logs?')) return;
        Storage.saveLogs([]);
        UI.renderLogs();
        UI.showToast('Logs limpos.', 'info');
    }

    function formatTimestamp(iso) {
        const d = new Date(iso);
        const date = d.toLocaleDateString('pt-BR');
        const time = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        return `${date} ${time}`;
    }

    return { add, getAll, getRecent, clearLogs, formatTimestamp };
})();
// ============================================================
// osService.js — CRUD e regras de negócio das OS
// ============================================================
const OSService = (() => {
    const STATUS_FLOW = [
        'Nova OS',
        'Verificação em andamento',
        'Orçamento feito',
        'Orçamento aprovado',
        'Finalizando',
        'OS Finalizada',
    ];

    function generateNumber() {
        const all = Storage.getOS();
        if (all.length === 0) return '1001';
        const nums = all.map(o => parseInt(o.numero, 10) || 1000);
        return String(Math.max(...nums) + 1);
    }

    function getAll() { return Storage.getOS(); }

    function getById(id) {
        return Storage.getOS().find(o => o.id === id) || null;
    }

    function create(data) {
        const all = Storage.getOS();
        const os = {
            id: Date.now().toString(),
            numero: generateNumber(),
            cliente: data.cliente.trim(),
            veiculo: data.veiculo.trim(),
            placa: data.placa.trim().toUpperCase(),
            descricao: data.descricao.trim(),
            tipo: data.tipo || 'revisão',
            tecnico: data.tecnico || '',
            status: 'Nova OS',
            pecasRecebidas: false,
            orcamento: [],
            orcamentoAprovado: false,
            dataCriacao: new Date().toISOString(),
            dataAtualizacao: new Date().toISOString(),
        };
        all.unshift(os);
        Storage.saveOS(all);
        LogService.add(os.numero, `OS criada para ${os.cliente} — ${os.veiculo} (${os.placa})`);
        return os;
    }

    function update(id, data) {
        const all = Storage.getOS();
        const idx = all.findIndex(o => o.id === id);
        if (idx === -1) return null;
        const os = { ...all[idx], ...data, dataAtualizacao: new Date().toISOString() };
        all[idx] = os;
        Storage.saveOS(all);
        return os;
    }

    function remove(id) {
        const all = Storage.getOS();
        const os = all.find(o => o.id === id);
        if (!os) return false;
        const filtered = all.filter(o => o.id !== id);
        Storage.saveOS(filtered);
        LogService.add(os.numero, `OS excluída — ${os.cliente}`);
        return true;
    }

    function advanceStatus(id) {
        const os = getById(id);
        if (!os) return null;
        const idx = STATUS_FLOW.indexOf(os.status);
        if (idx === -1 || idx >= STATUS_FLOW.length - 1) return os;
        const next = STATUS_FLOW[idx + 1];
        const updated = update(id, { status: next });
        LogService.add(os.numero, `Status alterado: "${os.status}" → "${next}"`);
        return updated;
    }

    function setStatus(id, status) {
        const os = getById(id);
        if (!os) return null;
        const updated = update(id, { status });
        LogService.add(os.numero, `Status alterado para: "${status}"`);
        return updated;
    }

    function approveBudget(id) {
        const os = getById(id);
        if (!os) return null;
        if (os.orcamento.length === 0) return null;
        const updated = update(id, { orcamentoAprovado: true, status: 'Orçamento aprovado' });
        LogService.add(os.numero, `Orçamento aprovado — Total: ${formatCurrency(BudgetService.calcTotal(os.orcamento))}`);
        return updated;
    }

    function markPartsReceived(id) {
        const os = getById(id);
        if (!os) return null;
        const updated = update(id, { pecasRecebidas: true, status: 'Orçamento aprovado' });
        LogService.add(os.numero, 'Peças marcadas como recebidas');
        return updated;
    }

    function startExecution(id) {
        const os = getById(id);
        if (!os) return null;
        const allowed = ['Orçamento aprovado', 'Finalizando'];
        if (!allowed.includes(os.status)) return null;
        const updated = update(id, { status: 'Finalizando' });
        LogService.add(os.numero, `Execução iniciada por ${os.tecnico || 'técnico'}`);
        return updated;
    }

    function finalize(id) {
        const os = getById(id);
        if (!os || os.status !== 'Finalizando') return null;
        const updated = update(id, { status: 'OS Finalizada', dataFinalizacao: new Date().toISOString() });
        LogService.add(os.numero, `OS finalizada — ${os.cliente} — ${os.veiculo}`);
        return updated;
    }

    function getStats() {
        const all = Storage.getOS();
        return {
            total: all.length,
            abertas: all.filter(o => o.status !== 'OS Finalizada').length,
            execucao: all.filter(o => o.status === 'Finalizando').length,
            aguardandoPecas: all.filter(o => o.status === 'Verificação em andamento').length,
            finalizadas: all.filter(o => o.status === 'OS Finalizada').length,
            garantia: all.filter(o => o.tipo === 'garantia').length,
        };
    }

    function getStatusFlow() { return [...STATUS_FLOW]; }

    function formatCurrency(val) {
        return val.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    return {
        getAll, getById, create, update, remove,
        advanceStatus, setStatus, approveBudget,
        markPartsReceived, startExecution, finalize,
        getStats, getStatusFlow, formatCurrency,
    };
})();
// ============================================================
// budgetService.js — Gestão de orçamentos
// ============================================================
const BudgetService = (() => {
    function calcItemTotal(qty, unitPrice) {
        return (parseFloat(qty) || 0) * (parseFloat(unitPrice) || 0);
    }

    function calcTotal(items) {
        return items.reduce((sum, item) => sum + calcItemTotal(item.qty, item.unitPrice), 0);
    }

    function addItem(osId, item) {
        const os = OSService.getById(osId);
        if (!os) return null;
        const newItem = {
            id: Date.now().toString(),
            name: item.name.trim(),
            qty: parseFloat(item.qty) || 1,
            unitPrice: parseFloat(item.unitPrice) || 0,
        };
        const orcamento = [...os.orcamento, newItem];
        const updated = OSService.update(osId, { orcamento });
        LogService.add(os.numero, `Item adicionado ao orçamento: ${newItem.name} (${newItem.qty}x)`);
        return updated;
    }

    function updateItem(osId, itemId, data) {
        const os = OSService.getById(osId);
        if (!os) return null;
        const orcamento = os.orcamento.map(i =>
            i.id === itemId ? { ...i, ...data } : i
        );
        return OSService.update(osId, { orcamento });
    }

    function removeItem(osId, itemId) {
        const os = OSService.getById(osId);
        if (!os) return null;
        const item = os.orcamento.find(i => i.id === itemId);
        const orcamento = os.orcamento.filter(i => i.id !== itemId);
        const updated = OSService.update(osId, { orcamento });
        if (item) LogService.add(os.numero, `Item removido do orçamento: ${item.name}`);
        return updated;
    }

    function formatCurrency(val) {
        return (parseFloat(val) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }

    return { calcItemTotal, calcTotal, addItem, updateItem, removeItem, formatCurrency };
})();
// ============================================================
// ui.js — Renderização e interações da interface
// ============================================================
const UI = (() => {

    // ── Helpers ──────────────────────────────────────────────
    function statusClass(status) {
        return 'status--' + status.toLowerCase()
            .replace(/\s+/g, '-')
            .replace(/ç/g, 'c').replace(/ã/g, 'a').replace(/é/g, 'e').replace(/ê/g, 'e').replace(/ó/g, 'o').replace(/ç/g, 'c');
    }

    function statusBadge(status) {
        return `<span class="status-badge ${statusClass(status)}">${status}</span>`;
    }

    function typeBadge(tipo) {
        return `<span class="type-badge type-${tipo}">${tipo.toUpperCase()}</span>`;
    }

    function formatDate(iso) {
        if (!iso) return '—';
        return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
    }

    function fmtCur(val) { return BudgetService.formatCurrency(val); }

    // ── Toast notifications ───────────────────────────────────
    function showToast(msg, type = 'info') {
        const container = document.getElementById('toastContainer');
        const icons = { success: '✓', error: '✕', info: 'ℹ' };
        const el = document.createElement('div');
        el.className = `toast toast-${type}`;
        el.innerHTML = `<span>${icons[type] || '•'}</span><span>${msg}</span>`;
        container.appendChild(el);
        setTimeout(() => el.remove(), 3200);
    }

    // ── Modal ─────────────────────────────────────────────────
    function openModal(title, bodyHtml) {
        document.getElementById('modalTitle').textContent = title;
        document.getElementById('modalBody').innerHTML = bodyHtml;
        document.getElementById('modal').classList.remove('hidden');
    }

    function closeModal(e) {
        if (e && e.target !== document.getElementById('modal')) return;
        document.getElementById('modal').classList.add('hidden');
        document.getElementById('modalBody').innerHTML = '';
    }

    // ── Dashboard ─────────────────────────────────────────────
    function renderDashboard() {
        const stats = OSService.getStats();
        const statCards = [
            { label: 'Total de OS', value: stats.total, color: '#f0a500', icon: '📋' },
            { label: 'OS Abertas', value: stats.abertas, color: '#3b82f6', icon: '🔓' },
            { label: 'Finalizando serviço', value: stats.execucao, color: '#f0a500', icon: '🔧' },
            { label: 'Verificando', value: stats.aguardandoPecas, color: '#8b5cf6', icon: '🔍' },
            { label: 'Finalizadas', value: stats.finalizadas, color: '#22c55e', icon: '✅' },
            { label: 'Garantia', value: stats.garantia, color: '#f43f5e', icon: '🛡' },
        ];
        document.getElementById('statsGrid').innerHTML = statCards.map(s => `
      <div class="stat-card" style="--stat-color:${s.color}">
        <div class="stat-label">${s.label}</div>
        <div class="stat-value">${s.value}</div>
        <div class="stat-icon">${s.icon}</div>
      </div>
    `).join('');

        // Recent OS
        const recent = OSService.getAll().slice(0, 6);
        document.getElementById('recentOS').innerHTML = recent.length
            ? recent.map(os => `
        <div class="recent-os-row">
          <div class="recent-os-info">
            <div class="num">${os.numero}</div>
            <div class="client">${os.cliente}</div>
            <div class="vehicle">${os.veiculo} — ${os.placa}</div>
          </div>
          ${statusBadge(os.status)}
        </div>
      `).join('')
            : '<div class="empty-state">Nenhuma OS cadastrada</div>';

        // Recent logs
        const logs = LogService.getRecent(8);
        document.getElementById('recentLogs').innerHTML = logs.length
            ? logs.map(l => `
        <div class="recent-log-item">
          <div class="recent-log-dot"></div>
          <div>
            <div class="recent-log-text">${l.action}</div>
            <div class="recent-log-time">${LogService.formatTimestamp(l.timestamp)}</div>
          </div>
        </div>
      `).join('')
            : '<div class="empty-state">Nenhuma atividade</div>';
    }

    // ── OS Table ──────────────────────────────────────────────
    function renderOSTable(list) {
        const user = App.currentUser();
        const isAdmin = user && user.role === 'admin';
        const all = list || OSService.getAll();

        if (all.length === 0) {
            document.getElementById('osTable').innerHTML = `<div class="empty-state">Nenhuma OS encontrada.</div>`;
            return;
        }

        const rows = all.map(os => {
            const total = BudgetService.calcTotal(os.orcamento);
            return `
        <tr>
          <td><span class="os-number">${os.numero}</span></td>
          <td>${os.cliente}</td>
          <td>${os.veiculo}<br><small style="color:var(--text-secondary)">${os.placa}</small></td>
          <td>${statusBadge(os.status)}</td>
          <td>${typeBadge(os.tipo)}</td>
          <td>${os.tecnico ? `<span class="tag-tecnico">${os.tecnico}</span>` : '<span style="color:var(--text-dim)">—</span>'}</td>
          <td style="font-family:var(--font-mono);font-size:0.82rem">${total > 0 ? fmtCur(total) : '—'}</td>
          <td style="color:var(--text-secondary);font-size:0.8rem">${formatDate(os.dataCriacao)}</td>
          <td>
            <div class="os-actions">
              <button class="btn-secondary btn-sm" onclick="UI.openOSDetail('${os.id}')">Ver</button>
              ${isAdmin ? `
                <button class="btn-secondary btn-sm" onclick="UI.openEditOS('${os.id}')">Editar</button>
                <button class="btn-danger btn-sm" onclick="UI.confirmDeleteOS('${os.id}')">Excluir</button>
              ` : ''}
            </div>
          </td>
        </tr>
      `;
        }).join('');

        document.getElementById('osTable').innerHTML = `
      <div class="os-table-wrap">
        <table class="os-table">
          <thead>
            <tr>
              <th>Nº OS</th>
              <th>Cliente</th>
              <th>Veículo / Placa</th>
              <th>Status</th>
              <th>Tipo</th>
              <th>Técnico</th>
              <th>Total Orç.</th>
              <th>Data</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    `;

        // Populate tech filter
        const techs = [...new Set(OSService.getAll().map(o => o.tecnico).filter(Boolean))];
        const sel = document.getElementById('filterTech');
        const cur = sel.value;
        sel.innerHTML = `<option value="">Todos os técnicos</option>` + techs.map(t => `<option value="${t}">${t}</option>`).join('');
        sel.value = cur;
    }

    function filterOS() {
        const q = (document.getElementById('searchOS').value || '').toLowerCase();
        const st = document.getElementById('filterStatus').value;
        const tp = document.getElementById('filterType').value;
        const tech = document.getElementById('filterTech').value;
        let list = OSService.getAll();
        if (q) list = list.filter(o => o.numero.toLowerCase().includes(q) || o.cliente.toLowerCase().includes(q));
        if (st) list = list.filter(o => o.status === st);
        if (tp) list = list.filter(o => o.tipo === tp);
        if (tech) list = list.filter(o => o.tecnico === tech);
        renderOSTable(list);
    }

    // ── OS Form ───────────────────────────────────────────────
    function clearOSForm() {
        ['osCliente', 'osVeiculo', 'osChassi', 'osDescricao'].forEach(id => {
            document.getElementById(id).value = '';
        });
        document.getElementById('osTipo').value = 'revisão';
        document.getElementById('osTecnico').value = '';
        document.getElementById('editingOsId').value = '';
        document.getElementById('osFormTitle').textContent = 'Nova Ordem de Serviço';
        _budgetRows = [];
        _editingOsId = null;
        renderBudgetRows();
    }

    let _budgetRows = [];
    let _editingOsId = null;

    function openEditOS(id) {
        const os = OSService.getById(id);
        if (!os) return;
        _editingOsId = id;
        document.getElementById('editingOsId').value = id;
        document.getElementById('osFormTitle').textContent = `Editando ${os.numero}`;
        document.getElementById('osCliente').value = os.cliente;
        document.getElementById('osVeiculo').value = os.veiculo;
        document.getElementById('osChassi').value = os.placa;
        document.getElementById('osDescricao').value = os.descricao;
        document.getElementById('osTipo').value = os.tipo;
        document.getElementById('osTecnico').value = os.tecnico || '';
        _budgetRows = os.orcamento.map(i => ({ ...i }));
        renderBudgetRows();
        App.navigate('new-os');
    }

    function addBudgetItemRow() {
        _budgetRows.push({ id: 'new-' + Date.now(), name: '', qty: 1, unitPrice: 0 });
        renderBudgetRows();
    }

    function renderBudgetRows() {
        const container = document.getElementById('budgetItemsContainer');
        const empty = document.getElementById('budgetEmpty');

        if (_budgetRows.length === 0) {
            if (empty) empty.style.display = 'block';
            container.querySelectorAll('.budget-col-label,.budget-item-row').forEach(el => el.remove());
            document.getElementById('budgetTotal').textContent = 'R$ 0,00';
            return;
        }

        if (empty) empty.style.display = 'none';
        container.innerHTML = `
      <div class="budget-col-label">
        <span>Item / Serviço</span><span>Qtd</span><span>Valor Unit.</span><span>Total</span><span></span>
      </div>
    ` + _budgetRows.map((row, i) => {
            const total = BudgetService.calcItemTotal(row.qty, row.unitPrice);
            return `
        <div class="budget-item-row" data-idx="${i}">
          <input type="text"   value="${escHtml(row.name)}"      placeholder="Nome do item/serviço"
                 oninput="UI._budgetRowChange(${i},'name',this.value)" />
          <input type="number" value="${row.qty}"                min="1"
                 oninput="UI._budgetRowChange(${i},'qty',this.value)" />
          <input type="number" value="${row.unitPrice}"           min="0" step="0.01" placeholder="0.00"
                 oninput="UI._budgetRowChange(${i},'unitPrice',this.value)" />
          <div class="budget-item-total">${fmtCur(total)}</div>
          <button class="btn-remove-item" onclick="UI._removeBudgetRow(${i})">✕</button>
        </div>
      `;
        }).join('');

        const total = _budgetRows.reduce((s, r) => s + BudgetService.calcItemTotal(r.qty, r.unitPrice), 0);
        document.getElementById('budgetTotal').textContent = fmtCur(total);
    }

    function _budgetRowChange(idx, field, val) {
        if (!_budgetRows[idx]) return;
        _budgetRows[idx][field] = field === 'name' ? val : parseFloat(val) || 0;
        // Update only the total cell
        const row = document.querySelector(`.budget-item-row[data-idx="${idx}"]`);
        if (row) {
            const t = BudgetService.calcItemTotal(_budgetRows[idx].qty, _budgetRows[idx].unitPrice);
            row.querySelector('.budget-item-total').textContent = fmtCur(t);
        }
        const grandTotal = _budgetRows.reduce((s, r) => s + BudgetService.calcItemTotal(r.qty, r.unitPrice), 0);
        document.getElementById('budgetTotal').textContent = fmtCur(grandTotal);
    }

    function _removeBudgetRow(idx) {
        _budgetRows.splice(idx, 1);
        renderBudgetRows();
    }

    function saveOS() {
        const id = document.getElementById('editingOsId').value;
        const data = {
            cliente: document.getElementById('osCliente').value.trim(),
            veiculo: document.getElementById('osVeiculo').value.trim(),
            placa: document.getElementById('osChassi').value.trim(),
            descricao: document.getElementById('osDescricao').value.trim(),
            tipo: document.getElementById('osTipo').value,
            tecnico: document.getElementById('osTecnico').value,
        };

        // Validate
        let valid = true;
        const fields = [
            { field: 'cliente', id: 'err-osCliente', msg: 'Informe o nome do cliente' },
            { field: 'veiculo', id: 'err-osVeiculo', msg: 'Informe o modelo do veículo' },
            { field: 'placa', id: 'err-osChassi', msg: 'Informe o chassi' },
            { field: 'descricao', id: 'err-osDescricao', msg: 'Descreva o problema' },
        ];
        fields.forEach(f => {
            const el = document.getElementById(f.id);
            if (!data[f.field]) { el.textContent = f.msg; valid = false; }
            else el.textContent = '';
        });
        if (!valid) return;

        if (id) {
            // Editing
            const os = OSService.getById(id);
            const orcamento = _budgetRows.map(r => ({
                id: r.id.startsWith('new-') ? Date.now().toString() + Math.random() : r.id,
                name: r.name, qty: r.qty, unitPrice: r.unitPrice,
            }));
            OSService.update(id, { ...data, orcamento });
            LogService.add(os.numero, `OS editada — ${data.cliente} — ${data.veiculo}`);
            showToast('OS atualizada com sucesso!', 'success');
        } else {
            // Creating
            const os = OSService.create(data);
            if (_budgetRows.length > 0) {
                const orcamento = _budgetRows.map(r => ({
                    id: Date.now().toString() + Math.random(),
                    name: r.name, qty: r.qty, unitPrice: r.unitPrice,
                }));
                OSService.update(os.id, { orcamento });
            }
            showToast('OS criada com sucesso!', 'success');
        }

        clearOSForm();
        App.navigate('os-list');
    }

    function confirmDeleteOS(id) {
        const os = OSService.getById(id);
        if (!os) return;
        openModal('Excluir OS', `
      <div class="confirm-box">
        <p>Deseja excluir a OS <strong>${os.numero}</strong>?<br>
        Cliente: ${os.cliente} — ${os.veiculo}</p>
        <div class="confirm-actions">
          <button class="btn-secondary" onclick="UI.closeModal()">Cancelar</button>
          <button class="btn-danger" onclick="UI._doDeleteOS('${id}')">Excluir</button>
        </div>
      </div>
    `);
    }

    function _doDeleteOS(id) {
        OSService.remove(id);
        closeModal();
        renderOSTable();
        renderDashboard();
        showToast('OS excluída.', 'info');
    }

    // ── OS Detail ─────────────────────────────────────────────
    function openOSDetail(id) {
        const os = OSService.getById(id);
        if (!os) return;
        renderOSDetail(os);
        App.navigate('os-detail');
    }

    function renderOSDetail(os) {
        const user = App.currentUser();
        const isAdmin = user && user.role === 'admin';
        const flow = OSService.getStatusFlow();
        const curIdx = flow.indexOf(os.status);
        const total = BudgetService.calcTotal(os.orcamento);

        const flowHtml = flow.map((s, i) => `
      <div class="flow-step ${i < curIdx ? 'done' : ''} ${i === curIdx ? 'active' : ''}">
        <span class="flow-step-num">${i + 1}</span>${s}
      </div>
    `).join('');

        const budgetRows = os.orcamento.length
            ? `<table class="modal-budget-table">
          <thead><tr><th>Item</th><th>Qtd</th><th>Unit.</th><th>Total</th></tr></thead>
          <tbody>
            ${os.orcamento.map(i => `
              <tr>
                <td>${escHtml(i.name)}</td>
                <td style="font-family:var(--font-mono)">${i.qty}</td>
                <td style="font-family:var(--font-mono)">${fmtCur(i.unitPrice)}</td>
                <td style="font-family:var(--font-mono);color:var(--accent)">${fmtCur(BudgetService.calcItemTotal(i.qty, i.unitPrice))}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <div class="modal-total-row">
          <span class="modal-total-label">TOTAL DO ORÇAMENTO</span>
          <span class="modal-total-val">${fmtCur(total)}</span>
        </div>`
            : `<div style="color:var(--text-dim);padding:1rem 0;font-size:0.85rem">Nenhum item no orçamento.</div>`;

        // Action buttons
        let actions = `<button class="btn-secondary" onclick="App.navigate('os-list')">← Voltar</button>`;

        if (isAdmin) {
            actions += `<button class="btn-secondary" onclick="UI.openEditOS('${os.id}')">✎ Editar</button>`;

            if (!os.orcamentoAprovado && os.orcamento.length > 0 && ['Nova OS', 'Verificação em andamento', 'Orçamento feito'].includes(os.status)) {
                actions += `<button class="btn-success" onclick="UI._approveBudget('${os.id}')">✓ Aprovar Orçamento</button>`;
            }
            if (os.status === 'Orçamento aprovado') {
                actions += `<button class="btn-info" onclick="UI._setStatusModal('${os.id}','Finalizando')">🔧 Iniciar Finalização</button>`;
            }
            if (os.status === 'Verificação em andamento') {
                actions += `<button class="btn-info" onclick="UI._setStatusModal('${os.id}','Orçamento feito')">📋 Marcar Orçamento Feito</button>`;
            }
            if (os.status === 'Finalizando') {
                actions += `<button class="btn-success" onclick="UI._finalizeOS('${os.id}')">🏁 Finalizar OS</button>`;
            }
            if (os.status !== 'OS Finalizada') {
                actions += `<button class="btn-secondary" onclick="UI._changeStatusModal('${os.id}')">↕ Alterar Status</button>`;
            }
        }

        // Technician start button
        if (['Orçamento aprovado', 'Finalizando'].includes(os.status)) {
            actions += `<button class="btn-primary" onclick="UI._startExecution('${os.id}')">▶ Iniciar Execução</button>`;
        }

        document.getElementById('osDetailContent').innerHTML = `
      <div class="page-header">
        <h2 class="page-title">${os.numero} — ${os.veiculo}</h2>
        <div style="display:flex;gap:.5rem;align-items:center">
          ${typeBadge(os.tipo)}
          ${statusBadge(os.status)}
        </div>
      </div>

      <div class="detail-card">
        <div class="detail-header">
          <div>
            <div class="detail-os-num">${os.numero}</div>
            <div class="detail-title">${os.cliente}</div>
          </div>
          <div style="text-align:right">
            <div style="font-family:var(--font-mono);font-size:0.75rem;color:var(--text-secondary)">CRIADA EM</div>
            <div style="font-size:0.9rem">${formatDate(os.dataCriacao)}</div>
          </div>
        </div>
        <div class="detail-body">
          <div class="flow-steps">${flowHtml}</div>

          <div class="detail-grid">
            <div class="detail-field"><label>CLIENTE</label><span>${os.cliente}</span></div>
            <div class="detail-field"><label>VEÍCULO</label><span>${os.veiculo}</span></div>
            <div class="detail-field"><label>PLACA</label><span style="font-family:var(--font-mono)">${os.placa}</span></div>
            <div class="detail-field"><label>TIPO</label><span>${typeBadge(os.tipo)}</span></div>
            <div class="detail-field"><label>TÉCNICO</label><span>${os.tecnico || '—'}</span></div>
            <div class="detail-field"><label>PEÇAS RECEBIDAS</label><span>${os.pecasRecebidas ? '✅ Sim' : '❌ Não'}</span></div>
            <div class="detail-field full-width"><label>DESCRIÇÃO DO PROBLEMA</label>
              <div class="detail-desc">${escHtml(os.descricao)}</div>
            </div>
          </div>

          <div class="detail-budget-wrap">
            <h3 class="section-title">Orçamento ${os.orcamentoAprovado ? '<span style="color:var(--success);font-size:0.75rem;margin-left:.5rem">✓ APROVADO</span>' : ''}</h3>
            ${budgetRows}
          </div>

          <div class="detail-actions">${actions}</div>
        </div>
      </div>
    `;
    }

    function _approveBudget(id) {
        const os = OSService.approveBudget(id);
        if (!os) { showToast('Adicione itens ao orçamento antes de aprovar.', 'error'); return; }
        showToast('Orçamento aprovado!', 'success');
        renderOSDetail(os);
        renderDashboard();
    }

    function _markParts(id) {
        const os = OSService.markPartsReceived(id);
        if (!os) return;
        showToast('Peças marcadas como recebidas!', 'success');
        renderOSDetail(os);
        renderDashboard();
    }

    function _startExecution(id) {
        const os = OSService.startExecution(id);
        if (!os) { showToast('Não é possível iniciar execução neste status.', 'error'); return; }
        showToast('Execução iniciada!', 'success');
        renderOSDetail(os);
        renderDashboard();
        renderTechnicianPanel();
    }

    function _finalizeOS(id) {
        const os = OSService.finalize(id);
        if (!os) { showToast('A OS precisa estar em Finalizando para encerrar.', 'error'); return; }
        showToast('OS finalizada!', 'success');
        renderOSDetail(os);
        renderDashboard();
    }

    function _setStatusModal(id, status) {
        const os = OSService.setStatus(id, status);
        if (os) { showToast(`Status atualizado: ${status}`, 'info'); renderOSDetail(os); renderDashboard(); }
    }

    function _changeStatusModal(id) {
        const os = OSService.getById(id);
        if (!os) return;
        const opts = OSService.getStatusFlow().map(s => `
      <button class="btn-secondary" style="width:100%;text-align:left;margin-bottom:.5rem"
        onclick="UI._setStatusModal('${os.id}','${s}');UI.closeModal()">
        ${s === os.status ? '● ' : '○ '}${s}
      </button>
    `).join('');
        openModal('Alterar Status', opts);
    }

    // ── Technician Panel ──────────────────────────────────────
    function renderTechnicianPanel() {
        const allowed = ['Orçamento aprovado', 'Finalizando', 'Verificação em andamento'];
        const list = OSService.getAll().filter(o => allowed.includes(o.status));

        const statusColors = {
            'Verificação em andamento': '#fbbf24',
            'Orçamento aprovado': '#3b82f6',
            'Finalizando': '#f0a500',
        };

        if (list.length === 0) {
            document.getElementById('technicianGrid').innerHTML = `<div class="empty-state">Nenhuma OS disponível para execução no momento.</div>`;
            return;
        }

        document.getElementById('technicianGrid').innerHTML = `<div class="tech-grid">` +
            list.map(os => `
        <div class="tech-card" style="--card-accent:${statusColors[os.status] || '#f0a500'}">
          <div class="tech-card-number">${os.numero}</div>
          <div class="tech-card-vehicle">${os.veiculo} — ${os.placa}</div>
          <div class="tech-card-service">${escHtml(os.descricao)}</div>
          <div class="tech-card-footer">
            ${statusBadge(os.status)}
            <div style="display:flex;gap:.5rem">
              <button class="btn-secondary btn-sm" onclick="UI.openOSDetail('${os.id}')">Detalhes</button>
              ${os.status === 'Finalizando'
                    ? `<button class="btn-success btn-sm" onclick="UI._finalizeOS('${os.id}')">🏁 Finalizar OS</button>`
                    : ''}
            </div>
          </div>
        </div>
      `).join('') + `</div>`;
    }

    // ── TV Mode ───────────────────────────────────────────────
    let _tvInterval = null;

    function renderTVMode() {
        const all = OSService.getAll();

        const columns = [
            { key: 'Nova OS', label: 'Nova \nOS', color: '#9ca3af', icon: '🆕' },
            { key: 'Verificação em andamento', label: 'Verificação\nem Andamento', color: '#fbbf24', icon: '🔍' },
            { key: 'Orçamento feito', label: 'Orçamento\nFeito', color: '#c4b5fd', icon: '📋' },
            { key: 'Orçamento aprovado', label: 'Orçamento\nAprovado', color: '#93c5fd', icon: '✅' },
            { key: 'Finalizando', label: 'Finalizando \nserviço', color: '#fcd34d', icon: '🔧' },
            { key: 'OS Finalizada', label: 'OS\nFinalizada', color: '#86efac', icon: '🏁' },
        ];

        const grid = document.getElementById('tvGrid');
        grid.innerHTML = columns.map(col => {
            const osInCol = all.filter(o => o.status === col.key);
            const cards = osInCol.length
                ? osInCol.map(os => `
            <div class="tv-card" style="--col-color:${col.color}">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:0.4rem">
                <span style="font-family:var(--font-mono);font-size:0.78rem;color:${col.color}">#${os.numero}</span>
                ${os.tipo === 'garantia' ? '<span style="font-size:0.65rem;background:rgba(244,63,94,0.2);color:#fda4af;border:1px solid rgba(244,63,94,0.4);padding:0.1rem 0.4rem;border-radius:3px">GARANTIA</span>' : ''}
              </div>
              <div style="font-family:var(--font-display);font-size:0.95rem;font-weight:700;line-height:1.2;margin-bottom:0.2rem">${os.veiculo}</div>
              <div style="font-family:var(--font-mono);font-size:0.72rem;color:var(--text-secondary);margin-bottom:0.3rem">${os.placa}</div>
              <div style="font-size:0.78rem;color:var(--text-secondary)">${os.cliente}</div>
              ${os.tecnico ? `<div style="font-size:0.7rem;color:${col.color};margin-top:0.4rem;opacity:0.8">👤 ${os.tecnico}</div>` : ''}
            </div>
          `).join('')
                : `<div style="text-align:center;padding:2rem 0.5rem;color:var(--text-dim);font-size:0.8rem">—</div>`;

            return `
        <div class="tv-column" style="--col-color:${col.color}">
          <div class="tv-column-header" style="border-bottom-color:${col.color}">
            <div style="font-size:1.4rem;margin-bottom:0.25rem">${col.icon}</div>
            <div class="tv-column-title">${col.label.replace('\n', '<br>')}</div>
            <span class="tv-column-count" style="color:${col.color}">${osInCol.length}</span>
          </div>
          <div class="tv-column-body">${cards}</div>
        </div>
      `;
        }).join('');
    }

    function startTVMode() {
        renderTVMode();
        updateTVClock();
        if (_tvInterval) clearInterval(_tvInterval);
        _tvInterval = setInterval(() => { renderTVMode(); updateTVClock(); }, 10000);
    }

    function stopTVMode() {
        if (_tvInterval) { clearInterval(_tvInterval); _tvInterval = null; }
    }

    function updateTVClock() {
        const el = document.getElementById('tvClock');
        if (el) el.textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }

    function toggleFullscreen() {
        if (!document.fullscreenElement) document.documentElement.requestFullscreen();
        else document.exitFullscreen();
    }

    // ── Logs ──────────────────────────────────────────────────
    function renderLogs() {
        const logs = LogService.getAll();
        const wrap = document.getElementById('logsTable');
        if (!wrap) return;
        if (logs.length === 0) {
            wrap.innerHTML = `<div class="empty-state">Nenhum log registrado.</div>`;
            return;
        }
        wrap.innerHTML = `<div class="logs-wrap">` +
            logs.map(l => `
        <div class="log-item">
          <div class="log-time">${LogService.formatTimestamp(l.timestamp)}</div>
          <div class="log-os">${l.osNumber}</div>
          <div class="log-action">${escHtml(l.action)}</div>
        </div>
      `).join('') + `</div>`;
    }

    // ── Utility ───────────────────────────────────────────────
    function escHtml(str) {
        if (!str) return '';
        return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    return {
        renderDashboard,
        renderOSTable, filterOS,
        clearOSForm, openEditOS, addBudgetItemRow, renderBudgetRows, saveOS,
        confirmDeleteOS, _doDeleteOS,
        openOSDetail, renderOSDetail,
        _approveBudget, _markParts, _startExecution, _finalizeOS,
        _setStatusModal, _changeStatusModal,
        renderTechnicianPanel,
        renderTVMode, startTVMode, stopTVMode, toggleFullscreen,
        renderLogs,
        showToast, openModal, closeModal,
        _budgetRowChange, _removeBudgetRow,
        escHtml,
    };
})();
// ============================================================
// app.js — Controlador principal: autenticação e roteamento
// ============================================================
const App = (() => {
    const USERS = [
        { username: 'admin', password: 'admin123', role: 'admin', label: 'Administrador' },
        { username: 'tecnico', password: 'tec123', role: 'tecnico', label: 'Técnico' },
    ];

    let _currentUser = null;

    function init() {
        _seedDemoData();
        const saved = Storage.getUser();
        if (saved) {
            _currentUser = saved;
            _showApp();
        }
        // Enter key on login
        document.getElementById('loginPass').addEventListener('keydown', e => {
            if (e.key === 'Enter') login();
        });
        document.getElementById('loginUser').addEventListener('keydown', e => {
            if (e.key === 'Enter') login();
        });
    }

    function login() {
        const user = document.getElementById('loginUser').value.trim();
        const pass = document.getElementById('loginPass').value;
        const found = USERS.find(u => u.username === user && u.password === pass);
        if (!found) {
            document.getElementById('loginError').classList.remove('hidden');
            return;
        }
        document.getElementById('loginError').classList.add('hidden');
        _currentUser = { ...found };
        Storage.saveUser(_currentUser);
        _showApp();
    }

    function logout() {
        _currentUser = null;
        Storage.clearUser();
        document.getElementById('app').classList.add('hidden');
        document.getElementById('loginScreen').classList.remove('hidden');
        document.getElementById('loginUser').value = '';
        document.getElementById('loginPass').value = '';
    }

    function currentUser() { return _currentUser; }

    function _showApp() {
        document.getElementById('loginScreen').classList.add('hidden');
        document.getElementById('app').classList.remove('hidden');

        // Apply role-based visibility
        const isAdmin = _currentUser.role === 'admin';
        document.querySelectorAll('.admin-only').forEach(el => {
            el.style.display = isAdmin ? '' : 'none';
        });
        document.getElementById('userBadge').textContent =
            `${_currentUser.label} (${_currentUser.username})`;

        navigate('dashboard');
    }

    function navigate(page) {
        // Stop TV mode if leaving
        if (page !== 'tv-mode') UI.stopTVMode();

        // Guard: tecnico can't access admin pages
        if (_currentUser && _currentUser.role === 'tecnico' && page === 'new-os') {
            UI.showToast('Acesso restrito ao administrador.', 'error');
            return;
        }
        if (_currentUser && _currentUser.role === 'tecnico' && page === 'logs') {
            UI.showToast('Acesso restrito ao administrador.', 'error');
            return;
        }

        // Deactivate all pages
        document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
        document.querySelectorAll('.nav-link').forEach(a => a.classList.remove('active'));

        const pageEl = document.getElementById(`page-${page}`);
        if (pageEl) {
            pageEl.classList.add('active');
            const navEl = document.querySelector(`[data-page="${page}"]`);
            if (navEl) navEl.classList.add('active');
        }

        // Per-page render
        switch (page) {
            case 'dashboard': UI.renderDashboard(); break;
            case 'os-list': UI.renderOSTable(); break;
            case 'new-os':
                // Only clear form if not already editing
                if (!document.getElementById('editingOsId').value) UI.clearOSForm();
                break;
            case 'technician': UI.renderTechnicianPanel(); break;
            case 'tv-mode': UI.startTVMode(); break;
            case 'logs': UI.renderLogs(); break;
        }

        window.scrollTo(0, 0);
    }

    // ── Seed demo data ────────────────────────────────────────
    function _seedDemoData() {
        if (Storage.getOS().length > 0) return; // Already seeded

        const demos = [
            {
                cliente: 'Cassiano Ricardo',
                veiculo: 'GTX Standard 2025',
                placa: 'YDV01614G425',
                descricao: 'Segunda revisão',
                tipo: 'revisão',
                tecnico: 'ROGER MARTINS DAUMER',
                status: 'Finalizando',
                orcamentoAprovado: true,
                pecasRecebidas: true,
                orcamento: [
                    { id: '1', name: 'Filtro de óleo', qty: 1, unitPrice: 132 },
                    { id: '2', name: 'Óleo sintético XPS 4T 5W40', qty: 4, unitPrice: 112 },
                    { id: '3', name: 'Mão de obra — revisão', qty: 1, unitPrice: 250 },
                ],
            },
            {
                cliente: 'Vitor Paulo da Silva',
                veiculo: 'GTI SE 2026',
                placa: 'YDV05687H526',
                descricao: 'Revisão completa de 300 horas.',
                tipo: 'revisão',
                tecnico: 'GABRIELL FELIPHER GAMBARO FRANCO',
                status: 'Orçamento aprovado',
                orcamentoAprovado: true,
                pecasRecebidas: false,
                orcamento: [
                    { id: '4', name: 'Filtro de óleo', qty: 1, unitPrice: 132 },
                    { id: '5', name: 'Tubo da vela de ignição', qty: 3, unitPrice: 291 },
                    { id: '6', name: 'Velas de ignição NGK DCPR8E', qty: 3, unitPrice: 73 },
                    { id: '7', name: 'Óleo sintético XPS 4T 5W40', qty: 4, unitPrice: 112 },
                    { id: '8', name: 'Mão de obra — revisão', qty: 1, unitPrice: 250 },
                ],
            },
            {
                cliente: 'Nicholas Mafra',
                veiculo: 'GTX Standard 2026',
                placa: 'YDV12102I526',
                descricao: 'Identificado no momento da revisão que a turbina foi montada errada de fábrica.',
                tipo: 'garantia',
                tecnico: 'THIAGO CESAR PITALUGA SOETHE',
                status: 'Orçamento feito',
                orcamentoAprovado: false,
                pecasRecebidas: false,
                orcamento: [
                    { id: '9', name: 'Cinta da turbina', qty: 1, unitPrice: 507 },
                    { id: '10', name: 'Anel de vedação', qty: 1, unitPrice: 111 },
                ],
            },
            {
                cliente: 'Jones da Silva',
                veiculo: 'GTX Limited 2025',
                placa: 'YDV66475F525',
                descricao: 'Primeira revisão.',
                tipo: 'revisão',
                tecnico: '',
                status: 'Nova OS',
                orcamentoAprovado: false,
                pecasRecebidas: false,
                orcamento: [],
            },
            {
                cliente: 'Cleiton Alves',
                veiculo: 'Wake BASE 2026',
                placa: 'YDV03740G526',
                descricao: 'Primeira revisão.',
                tipo: 'revisão',
                tecnico: 'GUSTAVO HENRIQUE SIBIRINO',
                status: 'OS Finalizada',
                orcamentoAprovado: true,
                pecasRecebidas: true,
                dataFinalizacao: new Date(Date.now() - 86400000).toISOString(),

                orcamento: [
                    { id: '11', name: 'Filtro de óleo', qty: 1, unitPrice: 132 },
                    { id: '12', name: 'Óleo sintético XPS 4T 5W40', qty: 4, unitPrice: 112 },
                    { id: '13', name: 'Mão de obra — revisão', qty: 1, unitPrice: 250 },
                ],
            },
        ];

        const now = Date.now();
        demos.forEach((d, i) => {
            const os = {
                id: (now + i).toString(),
                numero: String(1001 + i),
                cliente: d.cliente,
                veiculo: d.veiculo,
                placa: d.placa,
                descricao: d.descricao,
                tipo: d.tipo,
                tecnico: d.tecnico,
                status: d.status,
                pecasRecebidas: d.pecasRecebidas,
                orcamento: d.orcamento,
                orcamentoAprovado: d.orcamentoAprovado,
                dataCriacao: new Date(now - (demos.length - i) * 3600000 * 24).toISOString(),
                dataAtualizacao: new Date().toISOString(),
                ...(d.dataFinalizacao ? { dataFinalizacao: d.dataFinalizacao } : {}),
            };
            const all = Storage.getOS();
            all.push(os);
            Storage.saveOS(all);
        });

        // Log demo
        const logMsgs = [
            ['1005', 'OS Finalizada — Wake BASE 2026 — Wake BASE 2026'],
            ['1005', 'Execução iniciada por GUSTAVO HENRIQUE SIBIRINO'],
            ['1005', 'Peças marcadas como recebidas'],
            ['1005', 'Orçamento aprovado — Total: R$ 1.922,00'],
            ['1001', 'Execução iniciada por ROGER MARTINS DAUMER'],
            ['1001', 'Peças marcadas como recebidas'],
            ['1004', 'Jones da Silva — GTX Limited 2025'],
        ];
        const logs = logMsgs.map((l, i) => ({
            id: now + i + 1000,
            osNumber: l[0],
            action: l[1],
            timestamp: new Date(now - i * 1800000).toISOString(),
        }));
        Storage.saveLogs(logs);
    }

    return { init, login, logout, navigate, currentUser };
})();

// Boot
document.addEventListener('DOMContentLoaded', () => App.init());