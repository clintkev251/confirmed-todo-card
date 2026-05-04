# Confirmed Todo Card

A Home Assistant Lovelace card for your To-Do lists with two key improvements over the built-in card:

- ✅ **Check-off confirmation** — clicking a task's checkbox shows an inline prompt before marking it complete, preventing accidental check-offs
- 📅 **Due date filtering** — filter pills let you view tasks due today, this week, overdue, or with no date — with multi-select support
- 🔢 **Due date sorting** — tasks are automatically sorted earliest-first, with no-date tasks at the bottom
- 🗑️ **Delete with confirmation** — hover a task to reveal a delete button, confirmed via browser prompt

![Confirmed Todo Card](static/todo-card.png)

## Vibe Alert

This card is 100% vibe coded for my own personal use. I spent a long time struggling with the built-in task card's limitations and wanted something that would better meet my needs. Sharing in case others are looking for something similar.

---

## Installation

### Via HACS (recommended)

1. Open HACS in your Home Assistant instance
2. Go to **Frontend**
3. Click the **⋮ menu → Custom repositories**
4. Add `https://github.com/clintkev251/confirmed-todo-card` with category **Lovelace**
5. Search for **Confirmed Todo Card** and install it
6. Reload your browser

### Manual

1. Download `confirmed-todo-card.js` from the [latest release](../../releases/latest)
2. Copy it to `/config/www/confirmed-todo-card.js`
3. Go to **Settings → Dashboards → ⋮ → Resources → Add resource**:
   - URL: `/local/confirmed-todo-card.js`
   - Type: `JavaScript module`
4. Reload your browser

---

## Configuration

Add a **Manual card** in your dashboard with this YAML:

```yaml
type: custom:confirmed-todo-card
entity: todo.your_list_name
```

### Full options

| Option | Type | Default | Description |
|---|---|---|---|
| `entity` | string | **required** | The `todo.*` entity to display |
| `title` | string | entity friendly name | Card title |
| `confirm_text` | string | `Mark as complete?` | Text shown in the check-off confirmation prompt |
| `show_completed` | boolean | `false` | Show completed tasks in the "All" filter view |
| `default_filters` | list | `[all]` | Filter(s) active when the card first loads |

### Filter IDs

| ID | Description |
|---|---|
| `all` | Show everything (default) |
| `overdue` | Tasks past their due date |
| `today` | Tasks due today |
| `this_week` | Tasks due within the next 7 days |
| `future` | Tasks due after this week |
| `no_due` | Tasks with no due date set |

Filters are multi-select — several can be active at once. Selecting `all` clears all other filters.

### Examples

```yaml
# Show overdue and today's tasks by default
type: custom:confirmed-todo-card
entity: todo.household_tasks
default_filters:
  - overdue
  - today
```

```yaml
# Custom confirmation text, show completed tasks
type: custom:confirmed-todo-card
entity: todo.shopping_list
title: Shopping
confirm_text: Done with this?
show_completed: true
```

---

## Releasing a new version

1. Update `dist/confirmed-todo-card.js`
2. Create a GitHub release tagged `v1.0.0` (semver)
3. Attach `confirmed-todo-card.js` as a release asset

HACS reads release assets automatically — users will see an update notification.

---

## Contributing

Issues and PRs welcome!
