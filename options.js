const S = SDMSettings;
const { t, applyI18n } = SDMI18n;
const $ = id => document.getElementById(id);

let stored = S.withDefaults(null);

applyI18n();

function save() {
  return chrome.storage.local.set({ [S.STORAGE_KEY]: stored }).catch(e => {
    console.warn('[SDM] save failed', e);
    showToast(t('saveFailed'), true);
  });
}

let toastTimer = null;
function showToast(message, isError) {
  const toast = $('toast');
  toast.textContent = message;
  toast.classList.toggle('is-error', !!isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 3000);
}

function removeButton(label, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button btn-remove';
  button.setAttribute('aria-label', label);
  button.title = label;
  button.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  button.addEventListener('click', onClick);
  return button;
}

function emptyItem(text) {
  const li = document.createElement('li');
  li.className = 'empty';
  li.textContent = text;
  return li;
}

function describeOverride(o) {
  const parts = [];
  if (o.enabled === true) parts.push(t('detailOn'));
  if (o.enabled === false) parts.push(t('detailOff'));
  if (o.force) parts.push(t('detailForced'));
  if (o.contrast !== undefined) parts.push(`${t('contrast')} ${o.contrast}%`);
  if (o.brightness !== undefined) parts.push(`${t('brightness')} ${o.brightness}%`);
  if (o.sepia !== undefined) parts.push(`${t('sepiaShort')} ${o.sepia}%`);
  if (o.dimImages !== undefined) parts.push(o.dimImages ? t('detailDim') : t('detailNoDim'));
  if (o.blurEnabled !== undefined) parts.push(o.blurEnabled ? t('detailBlur') : t('detailNoBlur'));
  return parts.join(' · ');
}

function renderOverrides() {
  const list = $('overrides-list');
  list.replaceChildren();
  const hosts = Object.keys(stored.siteOverrides).filter(h => S.hasOverride(stored, h)).sort();
  $('btn-clear-overrides').disabled = hosts.length === 0;
  if (!hosts.length) {
    list.appendChild(emptyItem(t('noCustomSites')));
    return;
  }
  for (const host of hosts) {
    const li = document.createElement('li');
    const info = document.createElement('div');
    info.className = 'site-info';
    const name = document.createElement('span');
    name.className = 'site-name';
    name.textContent = host;
    const detail = document.createElement('span');
    detail.className = 'site-detail';
    detail.textContent = describeOverride(stored.siteOverrides[host]);
    info.append(name, detail);
    li.append(info, removeButton(t('removeSiteNamed', [host]), () => {
      delete stored.siteOverrides[host];
      save();
      render();
    }));
    list.appendChild(li);
  }
}

function renderIgnored() {
  const list = $('ignored-list');
  list.replaceChildren();
  if (!stored.blacklist.length) {
    list.appendChild(emptyItem(t('noIgnoredSites')));
    return;
  }
  for (const site of [...stored.blacklist].sort()) {
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'site-name';
    name.textContent = site;
    li.append(name, removeButton(t('removeSiteNamed', [site]), () => {
      stored.blacklist = stored.blacklist.filter(item => item !== site);
      save();
      render();
    }));
    list.appendChild(li);
  }
}

function render() {
  $('opt-scope').value = stored.enabled ? 'all' : 'chosen';
  document.querySelectorAll('input[name=when]').forEach(r => { r.checked = r.value === stored.when; });
  $('opt-start').value = stored.scheduleStart;
  $('opt-end').value = stored.scheduleEnd;
  $('schedule-times').hidden = stored.when !== 'schedule';
  $('opt-dim').checked = stored.dimImages;
  $('opt-blur').checked = stored.blurEnabled;
  $('opt-sync').checked = stored.syncEnabled;
  renderOverrides();
  renderIgnored();
}

$('opt-scope').addEventListener('change', e => {
  stored.enabled = e.target.value === 'all';
  save();
});

document.querySelectorAll('input[name=when]').forEach(radio => radio.addEventListener('change', () => {
  stored.when = radio.value;
  save();
  render();
}));

for (const [id, key] of [['opt-start', 'scheduleStart'], ['opt-end', 'scheduleEnd']]) {
  $(id).addEventListener('change', e => {
    if (!e.target.value) return;
    stored[key] = e.target.value;
    save();
  });
}

for (const [id, key] of [['opt-dim', 'dimImages'], ['opt-blur', 'blurEnabled'], ['opt-sync', 'syncEnabled']]) {
  $(id).addEventListener('change', e => {
    stored[key] = e.target.checked;
    save();
  });
}

$('btn-clear-overrides').addEventListener('click', () => {
  if (!confirm(t('confirmClearCustom'))) return;
  stored.siteOverrides = {};
  save();
  render();
});

function addIgnored() {
  const input = $('opt-new-site');
  const message = $('opt-add-message');
  const domain = S.normalizeDomain(input.value);
  message.classList.remove('is-info');
  if (!domain) {
    message.textContent = t('invalidDomain');
    input.setAttribute('aria-invalid', 'true');
    return;
  }
  input.setAttribute('aria-invalid', 'false');
  if (stored.blacklist.includes(domain)) {
    message.textContent = t('domainExists', [domain]);
    message.classList.add('is-info');
    return;
  }
  message.textContent = '';
  stored.blacklist.push(domain);
  input.value = '';
  save();
  render();
}

$('btn-opt-add').addEventListener('click', addIgnored);
$('opt-new-site').addEventListener('keydown', e => { if (e.key === 'Enter') addIgnored(); });
$('opt-new-site').addEventListener('input', () => { $('opt-add-message').textContent = ''; });

$('btn-export').addEventListener('click', () => {
  const data = JSON.stringify({ [S.STORAGE_KEY]: stored }, null, 2);
  const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `smart-dark-mode-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('btn-import').addEventListener('click', () => $('import-file').click());

$('import-file').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    if (file.size > 1024 * 1024) throw new Error('too large');
    stored = S.parseImport(JSON.parse(await file.text()));
    await save();
    render();
    showToast(t('importDone'));
  } catch (err) {
    showToast(t('importFailed'), true);
  }
});

$('btn-reset-all').addEventListener('click', async () => {
  if (!confirm(t('confirmResetAll'))) return;
  stored = S.migrate(null);
  await save();
  render();
  showToast(t('resetDone'));
});

chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && changes[S.STORAGE_KEY]) {
    stored = S.withDefaults(changes[S.STORAGE_KEY].newValue);
    render();
  }
});

chrome.commands.getAll(commands => {
  const command = commands.find(c => c.name === 'toggle-site');
  $('shortcut').textContent = command && command.shortcut ? command.shortcut : t('shortcutNotSet');
});

chrome.storage.local.get([S.STORAGE_KEY], result => {
  stored = S.withDefaults(result[S.STORAGE_KEY]);
  render();
});
