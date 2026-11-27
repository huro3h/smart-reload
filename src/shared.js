'use strict';

var SR = globalThis.SR || (globalThis.SR = {});

SR.KEY_DEFAULTS = 'defaults';
SR.KEY_RULES = 'rules';

SR.SESSION_KEY = 'smart-reload:session';
SR.RESTORE_KEY = 'smart-reload:restore';

SR.DEFAULT_PROFILE = {
  interval: 60,
  retryDelay: 5,
  skip: {
    typing: true,
    selection: true,
    media: true,
    recentInput: true,
    idleSeconds: 5,
  },
  restore: {
    scroll: true,
    form: true,
  },
  watch: {
    enabled: false,
    selector: '',
    reloadOnlyOnChange: true,
    notify: true,
  },
};

SR.MIN_INTERVAL = 2;
SR.MAX_INTERVAL = 86400;

SR.RESTORE_TTL = 120;

SR.COUNTDOWN_FROM = 30;

SR.BADGE_ON = ' ';

SR.BADGE_COLOR = '#1A73E8';

SR.BADGE_PULSE_COLOR = '#8AB4F8';

SR.BADGE_SKIP_COLOR = '#9AA0A6';

SR.clone = function (value) {
  return JSON.parse(JSON.stringify(value));
};

SR.merge = function (base, override) {
  const out = SR.clone(base);
  if (!override || typeof override !== 'object') return out;
  for (const key of Object.keys(out)) {
    if (!(key in override)) continue;
    const a = out[key];
    const b = override[key];
    if (a && typeof a === 'object' && !Array.isArray(a)) {
      out[key] = SR.merge(a, b);
    } else if (b !== undefined && b !== null) {
      out[key] = b;
    }
  }
  return out;
};

SR.normalizeProfile = function (profile) {
  const out = SR.merge(SR.DEFAULT_PROFILE, profile);
  out.interval = SR.clampInterval(out.interval);
  out.retryDelay = Math.min(Math.max(Number(out.retryDelay) || 5, 1), 60);
  out.skip.idleSeconds = Math.min(Math.max(Number(out.skip.idleSeconds) || 5, 1), 300);
  out.watch.selector = String(out.watch.selector || '').trim();
  return out;
};

SR.clampInterval = function (value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return SR.DEFAULT_PROFILE.interval;
  return Math.min(Math.max(n, SR.MIN_INTERVAL), SR.MAX_INTERVAL);
};

SR.getDefaults = async function () {
  const stored = await chrome.storage.local.get(SR.KEY_DEFAULTS);
  return SR.normalizeProfile(stored[SR.KEY_DEFAULTS]);
};

SR.setDefaults = async function (profile) {
  await chrome.storage.local.set({ [SR.KEY_DEFAULTS]: SR.normalizeProfile(profile) });
};

SR.getRules = async function () {
  const stored = await chrome.storage.local.get(SR.KEY_RULES);
  const rules = Array.isArray(stored[SR.KEY_RULES]) ? stored[SR.KEY_RULES] : [];
  return rules.map(SR.normalizeRule);
};

SR.setRules = async function (rules) {
  await chrome.storage.local.set({ [SR.KEY_RULES]: rules.map(SR.normalizeRule) });
};

SR.normalizeRule = function (rule) {
  return {
    id: rule && rule.id ? String(rule.id) : SR.newId(),
    pattern: String((rule && rule.pattern) || '').trim(),
    enabled: !(rule && rule.enabled === false),
    note: String((rule && rule.note) || '').trim(),
    profile: SR.normalizeProfile(rule && rule.profile),
  };
};

SR.newId = function () {
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
};

SR.matchesPattern = function (pattern, url) {
  const raw = String(pattern || '').trim();
  if (!raw || !url) return false;
  const body = raw.includes('://') ? raw : `*${raw}*`;
  const source = body
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  let re;
  try {
    re = new RegExp(`^${source}$`, 'i');
  } catch (err) {
    return false;
  }
  return re.test(url);
};

SR.pageKey = function (urlString) {
  try {
    const url = new URL(urlString);
    return url.origin + url.pathname + url.search;
  } catch (err) {
    return String(urlString || '');
  }
};

SR.findRule = function (rules, url) {
  for (const rule of rules) {
    if (rule.enabled && SR.matchesPattern(rule.pattern, url)) return rule;
  }
  return null;
};

SR.isSupportedUrl = function (url) {
  if (!url) return false;
  if (!/^https?:\/\//i.test(url)) return false;
  return !/^https:\/\/chromewebstore\.google\.com\//i.test(url) &&
    !/^https:\/\/chrome\.google\.com\/webstore\//i.test(url);
};

SR.normalizeText = function (text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
};

SR.hashText = function (text) {
  const s = String(text || '');
  let h1 = 0x811c9dc5;
  let h2 = 0xc2b2ae35;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  const a = (h1 >>> 0).toString(16).padStart(8, '0');
  const b = (h2 >>> 0).toString(16).padStart(8, '0');
  return a + b;
};

SR.formatDuration = function (seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}秒`;
  const m = Math.floor(s / 60);
  const rest = s % 60;
  if (m < 60) return rest ? `${m}分${rest}秒` : `${m}分`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm ? `${h}時間${mm}分` : `${h}時間`;
};

SR.SKIP_LABELS = {
  typing: '入力中',
  selection: 'テキスト選択中',
  media: '再生中',
  recentInput: '操作中',
  unchanged: '変化なし',
};

if (typeof module !== 'undefined' && module.exports) module.exports = SR;
