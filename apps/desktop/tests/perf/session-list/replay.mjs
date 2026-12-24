import { createApp, h, nextTick, ref } from 'vue';
import { IconResolverKey } from '../../../src/renderer/ui';
import { getIcon } from '../../../src/renderer/ui/icons/icons';
import { createPinia } from 'pinia';
import { createKimiI18n } from '../../../src/renderer/i18n';
import { useAppDialogs } from '../../../src/renderer/client/composables';
import SessionListPanel from '../../../src/renderer/features/sidebar/SessionListPanel.vue';
import '../../../src/renderer/style.css';
import { seedSessions, seedWorkspaces } from './client.mjs';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const until = async (check, label) => {
  for (let waited = 0; waited < 20_000; waited += 25) {
    if (check()) return;
    await sleep(25);
  }
  throw new Error(`timeout waiting for ${label}`);
};

const i18n = createKimiI18n({ locale: 'en' });
useAppDialogs().completeOnboarding();
document.documentElement.style.height = '100%';
document.body.style.cssText = 'height:100%;margin:0';
document.querySelector('#app').style.cssText = 'height:100vh;width:280px;display:flex';

const shown = ref(false);
const statusTab = ref('open');
const app = createApp({
  setup: () => () => shown.value ? h(SessionListPanel, { statusTab: statusTab.value, 'onUpdate:statusTab': v => { statusTab.value = v; }, style: 'height:100%;width:100%' }) : null,
});
app.provide(IconResolverKey, name => getIcon(name)?.component);
app.use(createPinia());
app.use(i18n);
app.mount('#app');

const list = () => document.querySelector('.sessions');
const rows = () => document.querySelectorAll('.sessions .se');

function heapSlope(samples) {
  const tail = samples.slice(Math.floor(samples.length / 2));
  const n = tail.length;
  const sumX = tail.reduce((acc, _, i) => acc + i, 0);
  const sumY = tail.reduce((acc, v) => acc + v, 0);
  const sumXY = tail.reduce((acc, v, i) => acc + i * v, 0);
  const sumX2 = tail.reduce((acc, _, i) => acc + i * i, 0);
  const denominator = n * sumX2 - sumX * sumX;
  if (denominator === 0) return 0;
  return (n * sumXY - sumX * sumY) / denominator;
}


window.soak = async (cycles = 30) => {
  const samples = [];
  for (let cycle = 0; cycle < cycles; cycle++) {
    shown.value = false;
    await nextTick();
    await frame();
    shown.value = true;
    await nextTick();
    await frame();
    globalThis.gc?.();
    samples.push(performance.memory ? performance.memory.usedJSHeapSize : 0);
  }
  return samples;
};

window.replay = async (name, count = 400) => {
  const empty = name.endsWith('-empty');
  const baseName = empty ? name.slice(0, -'-empty'.length) : name;
  localStorage.setItem('kimi-web.sidebar-view-mode', baseName);
  seedWorkspaces(Math.max(1, Math.round(count / 16)));
  seedSessions(empty ? 0 : count, Math.max(1, Math.round(count / 16)));
  await nextTick();

  const beforeHeap = performance.memory ? performance.memory.usedJSHeapSize : 0;
  const started = performance.now();
  shown.value = true;
  await until(() => list() !== null && (rows().length > 0 || empty), 'first rows');
  await frame();
  const mountMs = performance.now() - started;

  let expanded = 0;
  while (expanded < 60) {
    const more = document.querySelector('.show-more');
    if (!more) break;
    more.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expanded += 1;
    await nextTick();
    await frame();
  }
  await frame();
  const dom = list()?.querySelectorAll('*').length ?? 0;
  const rowCount = rows().length;

  const frames = [];
  const el = list();
  for (let step = 0; step < 60; step++) {
    const start = performance.now();
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 240, bubbles: true }));
    el.scrollTop += 240;
    await frame();
    frames.push(performance.now() - start);
  }
  for (let step = 0; step < 60; step++) {
    const start = performance.now();
    el.scrollTop -= 240;
    await frame();
    frames.push(performance.now() - start);
  }
  frames.sort((a, b) => a - b);
  const frameP95Ms = frames[Math.floor(frames.length * 0.95)];
  const frameMaxMs = frames[frames.length - 1];
  const heapAfterScroll = performance.memory ? performance.memory.usedJSHeapSize : 0;

  const soakSamples = [];
  for (let cycle = 0; cycle < 40; cycle++) {
    shown.value = false;
    await nextTick();
    await frame();
    shown.value = true;
    await nextTick();
    await frame();
    globalThis.gc?.();
    soakSamples.push(performance.memory ? performance.memory.usedJSHeapSize : 0);
  }
  await sleep(200);
  const heapAfterSoak = performance.memory ? performance.memory.usedJSHeapSize : 0;

  return {
    scenario: name,
    leakedDomNodes: shown.value ? document.querySelectorAll(".session-list-panel *").length : 0,
    seeded: count,
    mountMs,
    expandedShowMore: expanded,
    rowCount,
    dom,
    frameP95Ms,
    frameMaxMs,
    heapBefore: beforeHeap,
    heapAfterScroll,
    heapAfterSoak,
    soakGrowthBytes: heapAfterSoak - heapAfterScroll,
    soakSlopeBytesPerCycle: heapSlope(soakSamples),
  };
};
