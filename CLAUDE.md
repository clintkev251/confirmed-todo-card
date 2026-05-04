# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project overview

A Home Assistant Lovelace custom card distributed via HACS. There is no build system — `dist/confirmed-todo-card.js` is both the source and the artifact that HACS serves to users. Edit it directly.

## No build/test commands

There is no package.json, bundler, or test suite. Development means editing `dist/confirmed-todo-card.js` and reloading the browser in a live Home Assistant instance. To test changes, copy the file to `/config/www/confirmed-todo-card.js` on the HA instance and do a hard reload.

## Architecture

The entire card is a single vanilla Web Component (`ConfirmedTodoCard extends HTMLElement`) using shadow DOM. Key design points:

- **State** is held in three instance fields: `_items` (raw list from HA), `_filters` (active filter IDs as a `Set`), and `_pending` (map of `uid → true` for items awaiting confirmation).
- **Data loading** calls the `todo/item/list` WebSocket API via `this._hass.callWS(...)`. Actions (complete, uncomplete, delete) call `todo.update_item` / `todo.remove_item` services, then reload items from scratch (`this._loaded = false; this._loadItems()`).
- **Rendering** is full re-render on every state change (`this.shadowRoot.innerHTML = ...`), with event listeners re-attached after each render. There is no virtual DOM or diffing.
- **Filter logic**: `all` is mutually exclusive with specific filters. Toggling a specific filter removes `all`; if all specific filters are deselected, it falls back to `all`. Completed items only appear in the `all` view when `show_completed: true`.
- **Confirmation flow**: clicking a checkbox sets `_pending[uid] = true` and re-renders the item as an inline confirm/cancel prompt. Confirming calls the service; cancelling deletes from `_pending` and re-renders.

## HACS release process

HACS reads `hacs.json` (which points to `confirmed-todo-card.js`) and serves release assets. To publish a new version: create a GitHub release tagged `vX.Y.Z` and attach `confirmed-todo-card.js` as the release asset. Users receive an update notification automatically.
