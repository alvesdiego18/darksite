// Minimal DOM and chrome.* stand-ins, enough to run popup.js and background.js under node:vm
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function fakeElement(id) {
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  return {
    id, style: {}, dataset: {}, value: '', checked: false, disabled: false, hidden: false,
    textContent: '', innerHTML: '', title: '', className: '', children: [],
    classList: {
      add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c),
      toggle: (c, on) => { (on === undefined ? !classes.has(c) : on) ? classes.add(c) : classes.delete(c); }
    },
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    fire(type, extra = {}) { (listeners[type] || []).forEach(fn => fn({ type, preventDefault() {}, target: this, ...extra })); },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute: k => attrs[k], removeAttribute(k) { delete attrs[k]; },
    appendChild(c) { this.children.push(c); return c; }, append(...c) { this.children.push(...c); },
    replaceChildren() { this.children = []; }, focus() {}, click() {}
  };
}

function loadPopup({ url, stored, statusResponse = null }) {
  const els = {};
  const state = { saved: null, messages: [], runtimeMessages: [], injected: false };
  const document = {
    getElementById: id => els[id] || (els[id] = fakeElement(id)),
    createElement: tag => fakeElement(tag),
    querySelectorAll: () => [],
    addEventListener() {},
    documentElement: {},
    visibilityState: 'visible'
  };
  const windowListeners = {};
  const chrome = {
    runtime: {
      lastError: null,
      sendMessage: (m) => { state.runtimeMessages.push(m); return Promise.resolve({ success: true }); },
      openOptionsPage() {}
    },
    i18n: { getMessage: (k, subs) => subs ? `${k}:${[].concat(subs).join(',')}` : k, getUILanguage: () => 'pt-BR' },
    tabs: {
      query: (q, cb) => cb([{ id: 7, url }]),
      sendMessage: (id, m) => {
        state.messages.push(m);
        if (m.type === 'SDM_GET_STATUS') return statusResponse ? Promise.resolve(statusResponse) : Promise.reject(new Error('no receiver'));
        return Promise.resolve();
      }
    },
    scripting: { executeScript: async () => { state.injected = true; } },
    storage: {
      local: {
        get: (k, cb) => cb({ sdm_settings: stored }),
        set: (o, cb) => { state.saved = JSON.parse(JSON.stringify(o.sdm_settings)); cb && cb(); }
      },
      onChanged: { addListener() {} }
    }
  };
  const ctx = vm.createContext({
    URL, console, setTimeout, clearTimeout, Promise, document, chrome,
    localStorage: { getItem() {}, setItem() {} },
    window: { addEventListener: (t, f) => { windowListeners[t] = f; }, close() {} }
  });
  ctx.globalThis = ctx;
  for (const file of ['lib/settings.js', 'lib/i18n.js', 'popup.js']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), ctx, { filename: file });
  }
  return { els, state, windowListeners, ctx };
}

function loadBackground({ stored } = {}) {
  const listeners = {};
  const on = name => ({ addListener: fn => { listeners[name] = fn; } });
  const state = { stored: stored ? JSON.parse(JSON.stringify(stored)) : undefined, registered: [], badges: [], sync: {} };
  const chrome = {
    i18n: { getMessage: k => k },
    runtime: { onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message') },
    storage: {
      local: {
        get: async () => ({ sdm_settings: state.stored }),
        set: async o => { state.stored = JSON.parse(JSON.stringify(o.sdm_settings)); }
      },
      sync: { QUOTA_BYTES_PER_ITEM: 8192, get: async k => ({ [k]: state.sync[k] }), set: async o => Object.assign(state.sync, o) },
      onChanged: on('storage')
    },
    scripting: {
      getRegisteredContentScripts: async () => state.registered,
      unregisterContentScripts: async ({ ids }) => { state.registered = state.registered.filter(s => !ids.includes(s.id)); },
      registerContentScripts: async scripts => { state.registered.push(...scripts); },
      executeScript: async () => {}, insertCSS: async () => {}
    },
    alarms: { create: async () => {}, clear: async () => {}, onAlarm: on('alarm') },
    action: {
      setBadgeText: async o => state.badges.push(o), setBadgeBackgroundColor: async () => {}, setTitle: async () => {}
    },
    contextMenus: { removeAll: cb => cb(), create() {}, onClicked: on('menu') },
    commands: { onCommand: on('command') },
    tabs: { onUpdated: on('tabUpdated'), sendMessage: async () => ({}), query: async () => [] }
  };
  const ctx = vm.createContext({ console, URL, Promise, setTimeout, clearTimeout, chrome, fetch: async () => { throw new Error('offline'); } });
  ctx.self = ctx;
  ctx.globalThis = ctx;
  ctx.importScripts = (...files) => files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }));
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'background.js'), 'utf8'), ctx, { filename: 'background.js' });
  return { ctx, state, listeners };
}

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));

module.exports = { loadPopup, loadBackground, tick };
