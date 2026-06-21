/**
 * Confirmed Todo Card for Home Assistant
 * - Requires confirmation before marking tasks complete
 * - Filterable by due date, with multi-select and configurable defaults
 * - Works with any todo.* entity
 *
 * Filter IDs: all | overdue | today | this_week | future | no_due
 *
 * Config options:
 *   entity          (required) todo entity id
 *   title           card title (defaults to entity friendly name)
 *   confirm_text    text shown before completing a task
 *   show_completed  show completed items in the "All" view
 *   default_filters list of filter IDs active on first load
 *                   e.g. [overdue, today]  →  show today + earlier by default
 *                   omit or use [all]      →  show everything (original behaviour)
 */

const ALL_FILTER_IDS = new Set(['all', 'overdue', 'today', 'this_week', 'future', 'no_due']);

class ConfirmedTodoCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._items = [];
    this._filters = new Set(['all']); // active filter IDs
    this._pending = {};               // uid -> true when awaiting confirmation
  }

  setConfig(config) {
    if (!config.entity) throw new Error('"entity" is required (e.g. entity: todo.my_list)');
    this._config = {
      title: null,
      show_completed: false,
      confirm_text: 'Mark as complete?',
      default_filters: ['all'],
      ...config,
    };

    // Apply default_filters on first config (not on re-renders)
    if (!this._filtersInitialized) {
      this._filtersInitialized = true;
      this._applyFilterSelection(this._config.default_filters);
    }

    // If the entity was changed in the card editor after the first load,
    // re-point the live subscription at the new list.
    if (this._subInit && this._hass) this._subscribe();

    this.render();
  }

  /** Replace the active filter set, enforcing the all/specific mutual-exclusion rule. */
  _applyFilterSelection(ids) {
    const valid = (Array.isArray(ids) ? ids : [ids]).filter(id => ALL_FILTER_IDS.has(id));
    if (valid.length === 0 || valid.includes('all')) {
      this._filters = new Set(['all']);
    } else {
      this._filters = new Set(valid);
    }
  }

  set hass(hass) {
    this._hass = hass;
    // Subscribe once; the subscription pushes fresh items on every change,
    // from this card or from anywhere else (other devices, automations, upstream).
    if (!this._subInit) {
      this._subInit = true;
      this._subscribe();
    }
  }

  connectedCallback() {
    // HA can move cards in the DOM (disconnect + reconnect). Re-subscribe if needed.
    if (this._subInit && !this._unsubPromise && this._hass && this._config) {
      this._subscribe();
    }
  }

  disconnectedCallback() {
    this._unsubscribe();
  }

  /** Open a live subscription to the todo list; falls back to a one-time load. */
  async _subscribe() {
    if (!this._hass || !this._config) return;
    this._unsubscribe(); // drop any prior subscription (e.g. entity changed)
    try {
      const unsubPromise = this._hass.connection.subscribeMessage(
        (msg) => this._onItemsUpdate(msg.items),
        { type: 'todo/item/subscribe', entity_id: this._config.entity },
      );
      this._unsubPromise = unsubPromise;
      await unsubPromise;
      this._subActive = true;
      // If we were disconnected while the subscription was being set up, tear it down.
      if (!this.isConnected) this._unsubscribe();
    } catch (e) {
      // Older HA cores (or non-todo entities) may not support the subscription.
      console.warn('[confirmed-todo-card] todo/item/subscribe unavailable, falling back to one-time load:', e);
      this._subActive = false;
      this._unsubPromise = null;
      if (!this._loaded) {
        this._loaded = true;
        this._loadItems();
      }
    }
  }

  _unsubscribe() {
    const p = this._unsubPromise;
    this._unsubPromise = null;
    this._subActive = false;
    if (p) {
      Promise.resolve(p)
        .then((unsub) => { try { unsub && unsub(); } catch (_) {} })
        .catch(() => {});
    }
  }

  /** Push handler: refresh items while preserving any in-progress confirmation. */
  _onItemsUpdate(items) {
    this._items = items || [];
    // Drop pending confirmations for items that vanished or are already completed,
    // but keep prompts for items that are still actionable.
    for (const uid of Object.keys(this._pending)) {
      const it = this._items.find(i => i.uid === uid);
      if (!it || it.status === 'completed') delete this._pending[uid];
    }
    this.render();
  }

  /** Fallback one-time fetch, used only when the subscription is unavailable. */
  async _loadItems() {
    if (!this._hass || !this._config) return;
    try {
      const result = await this._hass.callWS({
        type: 'todo/item/list',
        entity_id: this._config.entity,
      });
      this._items = result.items || [];
      this._pending = {};
      this.render();
    } catch (e) {
      console.error('[confirmed-todo-card] Error loading items:', e);
    }
  }

  // ─── Filtering ──────────────────────────────────────────────────────────────

  _itemMatchesFilters(item) {
    if (this._filters.has('all')) return true;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const weekEnd = new Date(todayStart);
    weekEnd.setDate(weekEnd.getDate() + 7);

    const dueStr = item.due || item.due_date;

    if (this._filters.has('no_due') && !dueStr) return true;

    if (dueStr) {
      const due = new Date(dueStr.length === 10 ? dueStr + 'T00:00:00' : dueStr);
      due.setHours(0, 0, 0, 0);
      if (this._filters.has('overdue')   && due < todayStart)                       return true;
      if (this._filters.has('today')     && due.getTime() === todayStart.getTime()) return true;
      if (this._filters.has('this_week') && due >= todayStart && due <= weekEnd)    return true;
      if (this._filters.has('future')    && due > weekEnd)                          return true;
    }

    return false;
  }

  _getFilteredItems() {
    const filtered = this._items.filter(item => {
      const completed = item.status === 'completed';
      if (completed && !this._config.show_completed) return false;
      if (completed) return this._filters.has('all');
      return this._itemMatchesFilters(item);
    });

    // Sort by due date ascending; items with no due date sink to the bottom
    return filtered.sort((a, b) => {
      const aStr = a.due || a.due_date;
      const bStr = b.due || b.due_date;
      if (!aStr && !bStr) return 0;
      if (!aStr) return 1;
      if (!bStr) return -1;
      return new Date(aStr) - new Date(bStr);
    });
  }

  // ─── Due date helpers ────────────────────────────────────────────────────────

  _formatDue(dueStr) {
    if (!dueStr) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const due = new Date(dueStr.length === 10 ? dueStr + 'T00:00:00' : dueStr);
    due.setHours(0, 0, 0, 0);
    const diff = Math.round((due - today) / 86_400_000);

    if (diff < -1) return { text: `${Math.abs(diff)}d overdue`, cls: 'overdue' };
    if (diff === -1) return { text: 'Yesterday', cls: 'overdue' };
    if (diff === 0)  return { text: 'Today', cls: 'today' };
    if (diff === 1)  return { text: 'Tomorrow', cls: 'soon' };
    if (diff < 7)    return { text: due.toLocaleDateString(undefined, { weekday: 'short' }), cls: '' };
    return { text: due.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), cls: '' };
  }

  // ─── Actions ─────────────────────────────────────────────────────────────────

  async _startToggle(item) {
    if (item.status === 'completed') {
      // Uncomplete immediately — no confirmation needed
      await this._hass.callService('todo', 'update_item', {
        entity_id: this._config.entity,
        item: item.uid,
        status: 'needs_action',
      });
      if (!this._subActive) { this._loaded = false; await this._loadItems(); }
    } else {
      // Require confirmation before completing
      this._pending[item.uid] = true;
      this.render();
    }
  }

  async _confirmComplete(uid) {
    delete this._pending[uid];
    this.render(); // immediately drop the confirm prompt; the push fills in the rest
    await this._hass.callService('todo', 'update_item', {
      entity_id: this._config.entity,
      item: uid,
      status: 'completed',
    });
    if (!this._subActive) { this._loaded = false; await this._loadItems(); }
  }

  _cancelComplete(uid) {
    delete this._pending[uid];
    this.render();
  }

  async _deleteItem(uid) {
    await this._hass.callService('todo', 'remove_item', {
      entity_id: this._config.entity,
      item: uid,
    });
    if (!this._subActive) { this._loaded = false; await this._loadItems(); }
  }

  // ─── Render ──────────────────────────────────────────────────────────────────

  render() {
    if (!this.shadowRoot) return;

    const entityState = this._hass?.states?.[this._config?.entity];
    const title = this._config?.title || entityState?.attributes?.friendly_name || 'To-Do';
    const items = this._getFilteredItems();

    const FILTERS = [
      { id: 'all',       label: 'All' },
      { id: 'overdue',   label: '🔴 Overdue' },
      { id: 'today',     label: '📅 Today' },
      { id: 'this_week', label: '📆 Week' },
      { id: 'future',    label: '⏭ Future' },
      { id: 'no_due',    label: '∞ No Date' },
    ];

    const itemsHtml = items.length === 0
      ? `<div class="empty">No tasks in this view</div>`
      : items.map(item => {
          const due = this._formatDue(item.due || item.due_date);
          const isPending = !!this._pending[item.uid];
          const isCompleted = item.status === 'completed';

          if (isPending) {
            return `
              <div class="item confirm-item">
                <div class="confirm-content">
                  <span class="confirm-label">${this._config.confirm_text}</span>
                  <span class="confirm-task">"${item.summary}"</span>
                </div>
                <div class="confirm-actions">
                  <button class="btn-yes" data-confirm="${item.uid}">✓ Yes</button>
                  <button class="btn-no"  data-cancel="${item.uid}">✗ No</button>
                </div>
              </div>`;
          }

          return `
            <div class="item ${isCompleted ? 'completed' : ''}">
              <div class="checkbox ${isCompleted ? 'checked' : ''}" data-toggle="${item.uid}" title="${isCompleted ? 'Uncheck' : 'Mark complete'}">
                ${isCompleted ? `<svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>` : ''}
              </div>
              <div class="item-body">
                <div class="item-summary">${item.summary}</div>
                ${due ? `<div class="item-due ${due.cls}">⏰ ${due.text}</div>` : ''}
              </div>
              <button class="btn-delete" data-delete="${item.uid}" title="Delete task">✕</button>
            </div>`;
        }).join('');

    this.shadowRoot.innerHTML = `
      <style>
        *, *::before, *::after { box-sizing: border-box; }
        :host { display: block; }

        ha-card { padding: 16px 16px 12px; }

        h2 {
          margin: 0 0 12px;
          font-size: 1.05em;
          font-weight: 500;
          color: var(--primary-text-color);
        }

        /* ── Filter pills ── */
        .filters {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          margin-bottom: 14px;
        }
        .filter-btn {
          border: 1px solid var(--divider-color);
          border-radius: 12px;
          padding: 3px 10px;
          font-size: 0.78em;
          cursor: pointer;
          background: transparent;
          color: var(--secondary-text-color);
          transition: all 0.15s;
          white-space: nowrap;
        }
        .filter-btn.active {
          background: var(--primary-color);
          border-color: var(--primary-color);
          color: white;
          font-weight: 500;
        }

        /* ── Items ── */
        .item {
          display: flex;
          align-items: flex-start;
          padding: 8px 0;
          border-bottom: 1px solid var(--divider-color);
          gap: 10px;
        }
        .item:last-child { border-bottom: none; }

        /* Checkbox */
        .checkbox {
          width: 20px; height: 20px;
          min-width: 20px;
          border: 2px solid var(--primary-color);
          border-radius: 4px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          margin-top: 1px;
          transition: background 0.15s;
        }
        .checkbox.checked {
          background: var(--primary-color);
        }
        .checkbox svg {
          width: 14px; height: 14px;
          fill: white;
        }

        /* Text */
        .item-body { flex: 1; min-width: 0; }
        .item-summary {
          font-size: 0.92em;
          line-height: 1.4;
          color: var(--primary-text-color);
          word-break: break-word;
        }
        .completed .item-summary {
          text-decoration: line-through;
          color: var(--secondary-text-color);
          opacity: 0.7;
        }
        .item-due {
          font-size: 0.76em;
          margin-top: 3px;
          color: var(--secondary-text-color);
        }
        .item-due.overdue { color: var(--error-color, #f44336); font-weight: 500; }
        .item-due.today   { color: var(--primary-color); font-weight: 500; }
        .item-due.soon    { color: var(--warning-color, #ff9800); }

        /* Delete button */
        .btn-delete {
          background: none;
          border: none;
          color: var(--secondary-text-color);
          cursor: pointer;
          font-size: 0.8em;
          opacity: 0;
          padding: 2px 4px;
          border-radius: 4px;
          transition: opacity 0.15s, color 0.15s;
          margin-top: 1px;
        }
        .item:hover .btn-delete { opacity: 1; }
        .btn-delete:hover { color: var(--error-color, #f44336); }

        /* Confirmation row */
        .confirm-item {
          flex-direction: column;
          gap: 6px;
          background: var(--secondary-background-color);
          border-radius: 8px;
          padding: 10px;
          margin: 4px 0;
          border-bottom: none !important;
        }
        .confirm-content {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .confirm-label {
          font-size: 0.8em;
          color: var(--secondary-text-color);
        }
        .confirm-task {
          font-size: 0.9em;
          color: var(--primary-text-color);
          font-weight: 500;
          word-break: break-word;
        }
        .confirm-actions {
          display: flex;
          gap: 8px;
        }
        .btn-yes {
          background: var(--primary-color);
          color: white;
          border: none;
          border-radius: 6px;
          padding: 5px 14px;
          cursor: pointer;
          font-size: 0.85em;
          font-weight: 500;
        }
        .btn-no {
          background: transparent;
          color: var(--secondary-text-color);
          border: 1px solid var(--divider-color);
          border-radius: 6px;
          padding: 5px 14px;
          cursor: pointer;
          font-size: 0.85em;
        }

        /* Empty state */
        .empty {
          text-align: center;
          color: var(--secondary-text-color);
          padding: 24px 0;
          font-size: 0.88em;
        }

      </style>

      <ha-card>
        <h2>${title}</h2>

        <div class="filters">
          ${FILTERS.map(f => `
            <button class="filter-btn ${this._filters.has(f.id) ? 'active' : ''}" data-filter="${f.id}">
              ${f.label}
            </button>`).join('')}
        </div>

        <div class="items-list">
          ${itemsHtml}
        </div>
      </ha-card>
    `;

    // ── Event listeners ──────────────────────────────────────────────────────

    // Filter buttons — multi-select with mutual exclusion against "all"
    this.shadowRoot.querySelectorAll('.filter-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.filter;

        if (id === 'all') {
          // "All" always clears everything else
          this._filters = new Set(['all']);
        } else {
          // Toggle this specific filter
          const next = new Set(this._filters);
          next.delete('all'); // specific filters replace "all"
          if (next.has(id)) {
            next.delete(id);
          } else {
            next.add(id);
          }
          // If nothing is left, fall back to "all"
          this._filters = next.size > 0 ? next : new Set(['all']);
        }

        this.render();
      });
    });

    // Toggle (checkbox click)
    this.shadowRoot.querySelectorAll('[data-toggle]').forEach(el => {
      el.addEventListener('click', () => {
        const item = this._items.find(i => i.uid === el.dataset.toggle);
        if (item) this._startToggle(item);
      });
    });

    // Confirm complete
    this.shadowRoot.querySelectorAll('[data-confirm]').forEach(btn => {
      btn.addEventListener('click', () => this._confirmComplete(btn.dataset.confirm));
    });

    // Cancel
    this.shadowRoot.querySelectorAll('[data-cancel]').forEach(btn => {
      btn.addEventListener('click', () => this._cancelComplete(btn.dataset.cancel));
    });

    // Delete
    this.shadowRoot.querySelectorAll('[data-delete]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (confirm(`Delete task: "${this._items.find(i => i.uid === btn.dataset.delete)?.summary}"?`)) {
          this._deleteItem(btn.dataset.delete);
        }
      });
    });
  }

  getCardSize() { return 4; }

  static getStubConfig() {
    return { entity: 'todo.shopping_list' };
  }
}

customElements.define('confirmed-todo-card', ConfirmedTodoCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'confirmed-todo-card',
  name: 'Confirmed Todo Card',
  description: 'To-Do list card with check-off confirmation and due date filtering',
  preview: true,
});
