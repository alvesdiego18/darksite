#!/usr/bin/env node
// Static checks that need no dependencies: syntax of every script, manifest and locale
// consistency, files referenced by the manifest, and (with --tag vX.Y.Z) the release version.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const errors = [];
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = f => fs.existsSync(path.join(ROOT, f));

const scripts = ['background.js', 'content.js', 'main-world.js', 'reader.js', 'popup.js', 'options.js',
  ...fs.readdirSync(path.join(ROOT, 'lib')).filter(f => f.endsWith('.js')).map(f => 'lib/' + f)];
for (const file of scripts) {
  try {
    execFileSync(process.execPath, ['--check', path.join(ROOT, file)], { stdio: 'pipe' });
  } catch (e) {
    errors.push(`${file}: syntax error\n${e.stderr}`);
  }
}

let manifest;
try {
  manifest = JSON.parse(read('manifest.json'));
} catch (e) {
  errors.push('manifest.json is not valid JSON');
}

const locales = {};
for (const dir of fs.readdirSync(path.join(ROOT, '_locales'))) {
  try {
    locales[dir] = JSON.parse(read(`_locales/${dir}/messages.json`));
  } catch (e) {
    errors.push(`_locales/${dir}/messages.json is not valid JSON`);
  }
}

if (manifest) {
  if (!/^\d+\.\d+\.\d+$/.test(manifest.version)) errors.push(`manifest version "${manifest.version}" is not X.Y.Z`);
  if (!locales[manifest.default_locale]) errors.push(`default_locale "${manifest.default_locale}" has no messages.json`);
  const referenced = [
    manifest.background && manifest.background.service_worker,
    manifest.action && manifest.action.default_popup,
    manifest.options_ui && manifest.options_ui.page,
    ...Object.values(manifest.icons || {}),
    ...Object.values((manifest.action && manifest.action.default_icon) || {})
  ].filter(Boolean);
  for (const file of referenced) if (!exists(file)) errors.push(`manifest references missing file ${file}`);
  for (const m of JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)) {
    for (const [dir, messages] of Object.entries(locales)) {
      if (!messages[m[1]]) errors.push(`_locales/${dir} is missing "${m[1]}" used by the manifest`);
    }
  }
  const pkg = JSON.parse(read('package.json'));
  if (pkg.version !== manifest.version) errors.push(`package.json version ${pkg.version} differs from manifest ${manifest.version}`);

  const tagIndex = process.argv.indexOf('--tag');
  if (tagIndex !== -1) {
    const tag = (process.argv[tagIndex + 1] || '').replace(/^refs\/tags\//, '');
    if (tag !== `v${manifest.version}`) errors.push(`tag ${tag} does not match manifest version v${manifest.version}`);
  }
}

// Every locale has the same keys, and every key used in the UI exists
const localeNames = Object.keys(locales);
for (const a of localeNames) {
  for (const b of localeNames) {
    for (const key of Object.keys(locales[a])) {
      if (!locales[b][key]) errors.push(`_locales/${b} is missing "${key}" (present in ${a})`);
    }
  }
}
const used = new Set();
for (const file of ['popup.html', 'popup.js', 'options.html', 'options.js', 'reader.js', 'background.js']) {
  const text = read(file);
  for (const m of text.matchAll(/(?:data-i18n(?:-[a-z-]+)?="|\bt\(\s*')([A-Za-z]+)/g)) used.add(m[1]);
}
const base = locales[manifest && manifest.default_locale] || {};
for (const key of used) if (!base[key]) errors.push(`message "${key}" is used but not defined`);

// Files loaded by the background and the HTML pages
for (const m of read('background.js').matchAll(/'((?:lib\/)?[\w-]+\.(?:js|css))'/g)) {
  if (!exists(m[1])) errors.push(`background.js references missing file ${m[1]}`);
}
for (const page of ['popup.html', 'options.html']) {
  for (const m of read(page).matchAll(/(?:src|href)="([^":]+\.(?:js|css))"/g)) {
    if (!exists(m[1])) errors.push(`${page} references missing file ${m[1]}`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`ok: ${scripts.length} scripts, ${localeNames.length} locales, ${used.size} messages`);
