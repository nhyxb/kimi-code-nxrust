#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import process from 'node:process';

const encoder = new TextEncoder();

const LIMITS = {
  files: 128,
  totalBytes: 32 * 1024 * 1024,
  cssBytes: 1024 * 1024,
  assetBytes: 6 * 1024 * 1024,
  bundleAssetsBytes: 16 * 1024 * 1024,
  tokenKeyBytes: 96,
  tokenValueBytes: 512,
  idBytes: 64,
  nameBytes: 80,
};

const RESERVED_STEMS = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);
const ASSET_SLOTS = [
  'avatar', 'welcome', 'emblem', 'badge',
  'companionIdle', 'companionThinking', 'companionStreaming', 'companionApproval', 'companionError', 'companionComplete',
];
const ASSET_SLOT_SET = new Set(ASSET_SLOTS);
const ASSET_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg']);
const STYLE_KEYS = new Set(['common', 'nocturne', 'moonlight']);
const TOKEN_KEY_RE = /^--[A-Za-z0-9_-]+$/;
const DEFAULT_ENUMS = {
  variant: ['auto', 'nocturne', 'moonlight', 'classic'],
  backdrop: ['mica', 'mica-alt', 'acrylic', 'solid'],
  ambientIntensity: ['off', 'subtle', 'vivid'],
  companionMode: ['full', 'welcome-only', 'off'],
};
const DEFAULT_BOOL_KEYS = ['prismRefraction', 'pianoRhythm', 'sonataAudio'];
const DEFAULT_KEY_SET = new Set(['activePackId', 'glassOpacity', ...DEFAULT_BOOL_KEYS, ...Object.keys(DEFAULT_ENUMS)]);

const errors = [];
const warnings = [];

function fatal(message) {
  errors.push(`✗ 致命：${message}——manifest 反序列化失败，整个包会被跳过`);
}

function dropped(message) {
  warnings.push(`⚠ 静默丢弃：${message}`);
}

function note(message) {
  warnings.push(`⚠ ${message}`);
}

function isPresent(value) {
  return value !== undefined && value !== null;
}

function asRequiredObject(value, label) {
  if (value === undefined) return null;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    fatal(`${label} 必须是对象（显式 null 也不行，缺省才能用默认值）`);
    return null;
  }
  return value;
}

function sanitizePackId(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '' || trimmed.length > LIMITS.idBytes) return null;
  if (!/^[a-z0-9]/.test(trimmed)) return null;
  if (trimmed.endsWith('.')) return null;
  if (!/^[a-z0-9._-]+$/.test(trimmed)) return null;
  if (trimmed.includes('..')) return null;
  if (RESERVED_STEMS.has(trimmed.split('.')[0])) return null;
  return trimmed;
}

function normalizeRelPath(raw) {
  const trimmed = raw.trim().replaceAll('\\', '/');
  if (trimmed === '' || trimmed.startsWith('/') || trimmed.includes(':')) return null;
  let hasSegment = false;
  for (const part of trimmed.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') return null;
    hasSegment = true;
  }
  return hasSegment ? trimmed : null;
}

function walkDir(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push({ path: full, isDir: true, bytes: 0 });
      walkDir(full, out);
    } else if (entry.isFile()) {
      out.push({ path: full, isDir: false, bytes: statSync(full).size });
    }
  }
  return out;
}

function checkDwmBorder(value) {
  if (!isPresent(value)) return;
  if (typeof value !== 'object' || Array.isArray(value)) {
    fatal('dwmBorder 必须是对象 { dark?, light? }');
    return;
  }
  for (const side of ['dark', 'light']) {
    const rgb = value[side];
    if (!isPresent(rgb)) continue;
    if (!Array.isArray(rgb) || rgb.length !== 3 || rgb.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      fatal(`dwmBorder.${side} 必须是 3 个 0–255 的整数数组`);
    }
  }
}

function checkTokens(value) {
  const tokens = asRequiredObject(value, 'tokens');
  if (tokens === null) return;
  for (const key of Object.keys(tokens)) {
    if (key !== 'dark' && key !== 'light') note(`tokens.${key} 不是可识别的乐章键（只认 dark/light），会被忽略`);
  }
  for (const variant of ['dark', 'light']) {
    const map = tokens[variant];
    if (!isPresent(map)) continue;
    if (typeof map !== 'object' || Array.isArray(map)) {
      fatal(`tokens.${variant} 必须是对象`);
      continue;
    }
    for (const [tokenKey, tokenValue] of Object.entries(map)) {
      if (typeof tokenValue !== 'string') {
        fatal(`tokens.${variant} 的 ${JSON.stringify(tokenKey)} 值必须是字符串`);
        continue;
      }
      if (!tokenKey.startsWith('--') || !TOKEN_KEY_RE.test(tokenKey) || encoder.encode(tokenKey).length > LIMITS.tokenKeyBytes) {
        dropped(`tokens.${variant}.${tokenKey} 键不合法（须 -- 开头、后接 A-Za-z0-9_-、≤96 字节），加载时被过滤`);
      }
      if (/[;{}\r\n]/.test(tokenValue) || encoder.encode(tokenValue).length > LIMITS.tokenValueBytes) {
        dropped(`tokens.${variant}.${tokenKey} 值含 ; { } 或换行、或超过 512 字节，加载时被过滤`);
      }
    }
  }
}

function checkStyles(value, opts) {
  const styles = asRequiredObject(value, 'styles');
  if (styles === null) return;
  for (const key of Object.keys(styles)) {
    if (!STYLE_KEYS.has(key)) note(`styles.${key} 不是可识别的样式键（只认 common/nocturne/moonlight），会被忽略`);
  }
  for (const styleKey of ['common', 'nocturne', 'moonlight']) {
    const rel = styles[styleKey];
    if (!isPresent(rel)) continue;
    if (typeof rel !== 'string') {
      fatal(`styles.${styleKey} 必须是字符串`);
      continue;
    }
    const normalized = normalizeRelPath(rel);
    if (normalized === null) {
      dropped(`styles.${styleKey}=${JSON.stringify(rel)} 是非法相对路径（含 ..、盘符或绝对路径）`);
      continue;
    }
    if (opts.singleFile) {
      note(`单文件导入只写入 manifest 本身，styles.${styleKey} 引用的 ${normalized} 不会随包带走`);
      continue;
    }
    const file = join(opts.dir, normalized);
    if (!existsSync(file) || !statSync(file).isFile()) {
      dropped(`styles.${styleKey} 指向的 ${normalized} 不存在，加载时该段 CSS 为空`);
      continue;
    }
    if (statSync(file).size > LIMITS.cssBytes) {
      dropped(`styles.${styleKey} 的 ${normalized} 超过 1 MiB，加载时被静默丢弃`);
    }
  }
}

function checkInlineCss(value) {
  if (!isPresent(value)) return;
  if (typeof value !== 'string') {
    fatal('inlineCss 必须是字符串');
    return;
  }
  if (encoder.encode(value).length > LIMITS.cssBytes) {
    dropped('inlineCss 超过 1 MiB，加载时被静默丢弃');
  }
}

function checkAssets(value, opts) {
  const assets = asRequiredObject(value, 'assets');
  if (assets === null) return;
  for (const key of Object.keys(assets)) {
    if (!ASSET_SLOT_SET.has(key)) note(`assets.${key} 不是可识别的槽位，会被忽略（可用槽位：${ASSET_SLOTS.join(' ')}）`);
  }
  let bundleBytes = 0;
  for (const slot of ASSET_SLOTS) {
    const rel = assets[slot];
    if (!isPresent(rel)) continue;
    if (typeof rel !== 'string') {
      fatal(`assets.${slot} 必须是字符串`);
      continue;
    }
    const normalized = normalizeRelPath(rel);
    if (normalized === null) {
      dropped(`assets.${slot}=${JSON.stringify(rel)} 是非法相对路径`);
      continue;
    }
    if (!ASSET_EXTS.has(extname(normalized).toLowerCase())) {
      dropped(`assets.${slot} 的 ${normalized} 扩展名不在 png/jpg/jpeg/webp/gif/svg 白名单`);
      continue;
    }
    if (opts.singleFile) {
      note(`单文件导入只写入 manifest 本身，assets.${slot} 引用的 ${normalized} 不会随包带走`);
      continue;
    }
    const file = join(opts.dir, normalized);
    if (!existsSync(file) || !statSync(file).isFile()) {
      dropped(`assets.${slot} 指向的 ${normalized} 不存在，该槽位回退内置图`);
      continue;
    }
    const bytes = statSync(file).size;
    if (bytes > LIMITS.assetBytes) {
      dropped(`assets.${slot} 的 ${normalized} 超过 6 MB，该槽位被静默丢弃`);
      continue;
    }
    bundleBytes += bytes;
  }
  if (bundleBytes > LIMITS.bundleAssetsBytes) {
    dropped(`槽位图片合计超过 16 MB，超出预算的槽位（字典序靠后者）被静默丢弃`);
  }
}

function checkDefaults(value) {
  if (!isPresent(value)) return;
  if (typeof value !== 'object' || Array.isArray(value)) {
    fatal('defaults 必须是对象');
    return;
  }
  for (const key of Object.keys(value)) {
    if (!DEFAULT_KEY_SET.has(key)) note(`defaults.${key} 不是可识别的键，会被忽略（defaults 当前也不会在切换包时应用）`);
  }
  for (const [key, allowed] of Object.entries(DEFAULT_ENUMS)) {
    const picked = value[key];
    if (!isPresent(picked)) continue;
    if (typeof picked !== 'string' || !allowed.includes(picked)) {
      fatal(`defaults.${key} 必须是 ${allowed.join(' | ')} 之一`);
    }
  }
  for (const key of DEFAULT_BOOL_KEYS) {
    const picked = value[key];
    if (!isPresent(picked)) continue;
    if (typeof picked !== 'boolean') fatal(`defaults.${key} 必须是布尔值`);
  }
  if (isPresent(value.glassOpacity) && typeof value.glassOpacity !== 'number') {
    fatal('defaults.glassOpacity 必须是数值');
  }
  if (isPresent(value.activePackId)) {
    if (typeof value.activePackId !== 'string') {
      fatal('defaults.activePackId 必须是字符串');
    } else if (sanitizePackId(value.activePackId) === null) {
      note('defaults.activePackId 不是合法 id，应用时会被回退到内置包');
    }
  }
}

function checkManifest(manifest, opts) {
  const schema = manifest.schemaVersion === undefined ? 1 : manifest.schemaVersion;
  if (typeof schema !== 'number' || !Number.isInteger(schema) || schema !== 1) {
    fatal(`schemaVersion 必须为整数 1（当前 ${JSON.stringify(manifest.schemaVersion)}；null 与字符串都会让整个包失效）`);
  }
  if (manifest.id === undefined) {
    fatal('id 不能缺失');
  }
  const id = sanitizePackId(manifest.id);
  if (id === null) {
    fatal(`id 不合法：${JSON.stringify(manifest.id)}（须 1–64 字符、小写字母/数字开头、仅 a-z 0-9 - _ .、不以 . 结尾、不含 ..、避开 Windows 保留名）`);
  }
  const name = typeof manifest.name === 'string' ? manifest.name.trim() : '';
  if (manifest.name === undefined) {
    fatal('name 不能缺失');
  } else if (name === '') {
    fatal('name 不能为空');
  } else if (encoder.encode(name).length > LIMITS.nameBytes) {
    fatal(`name 超过 80 字节（UTF-8，当前 ${encoder.encode(name).length} 字节）`);
  }
  if (manifest.version !== undefined && typeof manifest.version !== 'string') {
    fatal('version 必须是字符串（null 也不行，缺省才回退 1.0.0）');
  } else if (typeof manifest.version === 'string' && manifest.version.trim() === '') {
    note('version 为空，会自动回退为 1.0.0');
  }
  for (const key of ['author', 'description']) {
    if (manifest[key] !== undefined && typeof manifest[key] !== 'string') {
      fatal(`${key} 必须是字符串（null 也不行，缺省才为空）`);
    }
  }
  if (manifest.supportsVariants !== undefined) {
    if (!Array.isArray(manifest.supportsVariants) || manifest.supportsVariants.some((v) => typeof v !== 'string')) {
      fatal('supportsVariants 必须是字符串数组');
    } else {
      note('supportsVariants 是纯元数据，加载器当前不使用');
    }
  }
  checkDwmBorder(manifest.dwmBorder);
  checkTokens(manifest.tokens);
  if (
    isPresent(manifest.tokens) && typeof manifest.tokens === 'object' && !Array.isArray(manifest.tokens) &&
    ['dark', 'light'].some((variant) => {
      const map = manifest.tokens[variant];
      return isPresent(map) && typeof map === 'object' && !Array.isArray(map) && '--prism-glass-opacity' in map;
    })
  ) {
    note('tokens 里定义了 --prism-glass-opacity：它由运行时按工坊滑条写入，写进 tokens 会让滑条失灵');
  }
  checkStyles(manifest.styles, opts);
  checkInlineCss(manifest.inlineCss);
  checkAssets(manifest.assets, opts);
  checkDefaults(manifest.defaults);
  return id;
}

function checkDir(dir, id) {
  const dirName = basename(dir);
  if (id !== null && dirName !== id) {
    errors.push(`✗ 目录名 "${dirName}" 必须等于 manifest 的 id "${id}"：列表扫描能读到包，但切换时按 themes/<id> 定位会失败并回落内置外观`);
  }
  const entries = walkDir(dir);
  const fileCount = entries.filter((entry) => !entry.isDir).length;
  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  if (entries.length > LIMITS.files) note(`包内共 ${entries.length} 个条目（目录也计数），超过 128：目录导入会被拒绝`);
  if (totalBytes > LIMITS.totalBytes) note(`包内容总量 ${(totalBytes / 1048576).toFixed(1)} MiB 超过 32 MB：导入会被拒绝`);
  for (const entry of entries) {
    if (!entry.isDir && entry.bytes > LIMITS.assetBytes) {
      note(`${entry.path} 单文件超过 6 MB：zip 导入会拒绝该条目`);
    }
  }
  return { fileCount, totalBytes };
}

function main(args) {
  const target = args[0];
  if (target === undefined) {
    process.stderr.write('用法：node validate-pack.mjs <主题包目录 | manifest.json | 单文件主题.json>\n');
    return 2;
  }
  const abs = resolve(target);
  if (!existsSync(abs)) {
    process.stderr.write(`✗ 路径不存在：${abs}\n`);
    return 1;
  }
  let dir = null;
  let singleFile = false;
  if (statSync(abs).isDirectory()) dir = abs;
  else if (basename(abs) === 'manifest.json') dir = dirname(abs);
  else singleFile = true;
  const manifestPath = singleFile ? abs : join(dir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    process.stderr.write(`✗ 找不到 ${manifestPath}\n`);
    return 1;
  }
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (err) {
    process.stderr.write(`✗ 致命：manifest JSON 解析失败，整个包会被跳过：${err.message}\n`);
    return 1;
  }
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) {
    process.stderr.write('✗ 致命：manifest 顶层必须是 JSON 对象\n');
    return 1;
  }
  const opts = { dir, singleFile };
  const id = checkManifest(manifest, opts);
  let stats = null;
  if (dir !== null) stats = checkDir(dir, id);
  for (const warning of warnings) process.stderr.write(`${warning}\n`);
  if (errors.length > 0) {
    for (const message of errors) process.stderr.write(`${message}\n`);
    process.stderr.write(`\n共 ${errors.length} 项致命问题、${warnings.length} 项警告。修复致命问题后重新运行。\n`);
    return 1;
  }
  const summary = stats === null
    ? '单文件包'
    : `${stats.fileCount} 个文件、${(stats.totalBytes / 1024).toFixed(0)} KiB`;
  process.stdout.write(`✓ ${abs} 通过校验（${summary}${warnings.length > 0 ? `；${warnings.length} 项警告见 stderr` : ''}）\n`);
  return 0;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));
