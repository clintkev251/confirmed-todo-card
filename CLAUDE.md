# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

A Home Assistant Lovelace custom card distributed via HACS. There is no build system — `dist/confirmed-todo-card.js` is both the source and the artifact that HACS serves to users. Edit it directly.

## No build/test commands

There is no package.json, bundler, or test suite. Development means editing `dist/confirmed-todo-card.js` and reloading the browser in a live Home Assistant instance. To test changes, copy the file to `/config/www/confirmed-todo-card.js` on the HA instance and do a hard reload.

## Architecture

The entire card is a single vanilla Web Component (`ConfirmedTodoCard extends HTMLElement`) using shadow DOM. Key design points:

- **State** is held in three instance fields: `_items` (raw list from HA), `_filters` (active filter IDs as a `Set`), and `_pending` (map of `uid → true` for items awaiting confirmation).
- **Data loading** uses a live push subscription: `_subscribe()` opens `todo/item/subscribe` via `this._hass.connection.subscribeMessage(...)`, and `_onItemsUpdate()` re-renders whenever HA pushes a new item list (from this card, other devices, automations, or the upstream provider). The subscription is torn down in `disconnectedCallback` and re-opened in `connectedCallback` / when the entity changes. If the subscription fails (older core or unsupported entity), it falls back to a one-time `todo/item/list` fetch (`_loadItems`); in that mode only, actions reload from scratch (`this._subActive` is false → `this._loaded = false; this._loadItems()`). Actions (complete, uncomplete, delete) call `todo.update_item` / `todo.remove_item`; when subscribed, the resulting push refreshes state automatically.
- **Rendering** is full re-render on every state change (`this.shadowRoot.innerHTML = ...`), with event listeners re-attached after each render. There is no virtual DOM or diffing.
- **Filter logic**: `all` is mutually exclusive with specific filters. Toggling a specific filter removes `all`; if all specific filters are deselected, it falls back to `all`. Completed items only appear in the `all` view when `show_completed: true`.
- **Confirmation flow**: clicking a checkbox sets `_pending[uid] = true` and re-renders the item as an inline confirm/cancel prompt. Confirming calls the service; cancelling deletes from `_pending` and re-renders.

## HACS release process

HACS reads `hacs.json` (which points to `confirmed-todo-card.js`) and serves release assets. To publish a new version: create a GitHub release tagged `vX.Y.Z` and attach `confirmed-todo-card.js` as the release asset. Users receive an update notification automatically.
