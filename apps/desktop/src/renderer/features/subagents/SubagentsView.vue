<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { AppAgentProfileColor, AppAgentProfileDetail } from '../../core/api';
import { modelsStore } from '../../client/stores';
import {
  Button,
  Checkbox,
  Icon,
  IconButton,
  Input,
  RefreshIconButton,
  Select,
  Switch,
  Textarea,
} from '../../ui';
import ConfirmDialog from '../dialogs/ConfirmDialog.vue';
import { SUBAGENT_COLORS, SUBAGENT_TOOLS, useAgentProfiles } from './useAgentProfiles';

const props = withDefaults(defineProps<{ active?: boolean }>(), { active: true });
const { t } = useI18n();

const profiles = useAgentProfiles();
const { agents, loading, loaded, error, busy } = profiles;

const search = ref('');
const refreshing = ref(false);

const filteredAgents = computed(() => {
  const query = search.value.trim().toLowerCase();
  if (query === '') return agents.value;
  return agents.value.filter(
    (agent) =>
      agent.name.toLowerCase().includes(query) ||
      agent.description.toLowerCase().includes(query),
  );
});

const modelOptions = computed(() => {
  const store = modelsStore();
  const options = [{ value: '', label: t('subagents.editor.modelInherit') }];
  for (const model of store.models) {
    options.push({
      value: model.id,
      label: model.displayName ?? model.model ?? model.id,
    });
  }
  return options;
});

const effortOptions = computed(() => {
  const options = [{ value: '', label: t('subagents.editor.effortDefault') }];
  for (const effort of ['low', 'medium', 'high', 'max']) {
    const key = `subagents.efforts.${effort}`;
    const translated = t(key);
    options.push({ value: effort, label: translated === key ? effort : translated });
  }
  return options;
});

function colorLabel(color: AppAgentProfileColor): string {
  const key = `subagents.colors.${color}`;
  const translated = t(key);
  return translated === key ? color : translated;
}

function toolsLabel(agent: { tools: string[] | null }): string {
  return agent.tools === null
    ? t('subagents.allTools')
    : t('subagents.toolsCount', { count: agent.tools.length });
}

async function onRefresh(): Promise<void> {
  if (refreshing.value) return;
  refreshing.value = true;
  try {
    await profiles.refresh();
  } finally {
    refreshing.value = false;
  }
}

watch(
  () => props.active,
  (isActive) => {
    if (!isActive) return;
    if (!loaded.value && !loading.value) void profiles.refresh();
  },
  { immediate: true },
);

async function onToggle(agent: { name: string; enabled: boolean }, enabled: boolean): Promise<void> {
  await profiles.setEnabled(agent.name, enabled);
}

const deleteTarget = ref<string | null>(null);
const deleteConfirmOpen = computed(() => deleteTarget.value !== null);
const deleting = ref(false);

function askDelete(name: string): void {
  deleteTarget.value = name;
}

async function confirmDelete(): Promise<void> {
  const target = deleteTarget.value;
  if (target === null || deleting.value) return;
  deleting.value = true;
  try {
    const ok = await profiles.remove(target);
    if (ok) deleteTarget.value = null;
  } finally {
    deleting.value = false;
  }
}

const deleteMessage = computed(() =>
  deleteTarget.value === null
    ? ''
    : t('subagents.editor.deleteConfirmMessage', { name: deleteTarget.value }),
);

const editorOpen = ref(false);
const editingName = ref<string | null>(null);
const editorLoading = ref(false);
const editorEtags = ref('');
const saving = ref(false);
const formError = ref<string | null>(null);

const form = reactive({
  name: '',
  color: 'orange' as AppAgentProfileColor,
  model: '',
  effort: '',
  description: '',
  prompt: '',
  toolsMode: 'custom' as 'all' | 'custom',
  tools: [] as string[],
  injectAgentsMd: true,
  enabled: true,
});

const editorTitle = computed(() =>
  editingName.value === null ? t('subagents.editor.createTitle') : t('subagents.editor.editTitle'),
);
const editorSubtitle = computed(() =>
  editingName.value === null
    ? t('subagents.editor.createSubtitle')
    : t('subagents.editor.editSubtitle'),
);

function resetForm(): void {
  form.name = '';
  form.color = 'orange';
  form.model = '';
  form.effort = '';
  form.description = '';
  form.prompt = '';
  form.toolsMode = 'custom';
  form.tools = [];
  form.injectAgentsMd = true;
  form.enabled = true;
  editorEtags.value = '';
  formError.value = null;
}

function fillForm(detail: AppAgentProfileDetail): void {
  form.name = detail.name;
  form.color = detail.color ?? 'orange';
  form.model = detail.model ?? '';
  form.effort = detail.effort ?? '';
  form.description = detail.description;
  form.prompt = detail.prompt;
  form.toolsMode = detail.tools === null ? 'all' : 'custom';
  form.tools = detail.tools === null ? [] : [...detail.tools];
  form.injectAgentsMd = detail.injectAgentsMd;
  form.enabled = detail.enabled;
  editorEtags.value = detail.etag;
  formError.value = null;
}

function openCreate(): void {
  resetForm();
  editingName.value = null;
  editorOpen.value = true;
}

async function openEdit(name: string): Promise<void> {
  resetForm();
  editingName.value = name;
  editorOpen.value = true;
  editorLoading.value = true;
  try {
    const detail = await profiles.loadDetail(name);
    if (detail !== null && editingName.value === name) fillForm(detail);
  } finally {
    editorLoading.value = false;
  }
}

function closeEditor(): void {
  editorOpen.value = false;
  editingName.value = null;
  resetForm();
}

function toggleTool(tool: string, checked: boolean): void {
  form.tools = checked
    ? [...new Set([...form.tools, tool])]
    : form.tools.filter((item) => item !== tool);
}

const nameInvalid = computed(
  () => form.name.trim().length > 0 && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(form.name.trim()),
);

async function save(): Promise<void> {
  if (saving.value) return;
  const name = form.name.trim();
  const description = form.description.trim();
  const prompt = form.prompt.trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    formError.value = t('subagents.editor.nameInvalid');
    return;
  }
  if (description.length === 0) {
    formError.value = t('subagents.editor.descriptionRequired');
    return;
  }
  if (prompt.length === 0) {
    formError.value = t('subagents.editor.promptRequired');
    return;
  }
  saving.value = true;
  formError.value = null;
  try {
    const base = {
      description,
      prompt,
      color: form.color,
      model: form.model === '' ? null : form.model,
      effort: form.effort === '' ? null : form.effort,
      tools: form.toolsMode === 'all' ? null : [...form.tools],
      injectAgentsMd: form.injectAgentsMd,
      enabled: form.enabled,
    };
    const result =
      editingName.value === null
        ? await profiles.create({ name, ...base })
        : await profiles.update(editingName.value, {
            newName: name,
            etag: editorEtags.value,
            ...base,
          });
    if (result === null) {
      formError.value = profiles.error.value ?? t('subagents.editor.saveFailed');
      return;
    }
    closeEditor();
  } finally {
    saving.value = false;
  }
}

async function deleteFromEditor(): Promise<void> {
  const target = editingName.value;
  if (target === null) return;
  const ok = await profiles.remove(target);
  if (ok) closeEditor();
  else formError.value = profiles.error.value ?? t('subagents.editor.deleteFailed');
}
</script>

<template>
  <section class="sa-page" :class="{ 'is-editing': editorOpen }">
    <header class="sa-topbar" aria-hidden="true" />

    <div v-if="editorOpen" class="sa-body">
      <div class="sa-container">
        <div class="sa-editor-head">
          <div>
            <h1 class="sa-title sa-title--editor">{{ editorTitle }}</h1>
            <p class="sa-subtitle">{{ editorSubtitle }}</p>
          </div>
        </div>

        <div class="sa-card sa-editor-card">
          <div class="sa-scope-row">
            <span class="sa-scope-label">{{ t('subagents.scopeLabel') }}</span>
            <span class="sa-scope-chip">
              <Icon name="device-desktop" size="sm" />
              <span>{{ t('subagents.scopeLocalUser') }}</span>
              <Icon name="chevron-down" size="sm" />
            </span>
          </div>

          <div v-if="editorLoading" class="sa-state">{{ t('subagents.loading') }}</div>

          <template v-else>
            <div class="sa-form-grid">
              <label class="sa-field">
                <span class="sa-field-label">{{ t('subagents.editor.name') }} <span class="sa-required">*</span></span>
                <Input
                  v-model="form.name"
                  :placeholder="t('subagents.editor.namePlaceholder')"
                  :error="nameInvalid"
                />
                <span class="sa-field-hint">{{ t('subagents.editor.nameHint') }}</span>
              </label>

              <div class="sa-field">
                <span class="sa-field-label">{{ t('subagents.editor.color') }}</span>
                <div class="sa-swatches" role="radiogroup" :aria-label="t('subagents.editor.color')">
                  <button
                    v-for="color in SUBAGENT_COLORS"
                    :key="color"
                    type="button"
                    role="radio"
                    class="sa-swatch"
                    :class="[`sa-swatch--${color}`, { 'is-selected': form.color === color }]"
                    :aria-checked="form.color === color"
                    :aria-label="colorLabel(color)"
                    :title="colorLabel(color)"
                    @click="form.color = color"
                  >
                    <span class="sa-swatch-inner" aria-hidden="true">
                      <span /><span />
                    </span>
                  </button>
                </div>
              </div>
            </div>

            <div class="sa-form-grid sa-form-grid--model">
              <label class="sa-field">
                <span class="sa-field-label">{{ t('subagents.editor.model') }}</span>
                <Select
                  :model-value="form.model"
                  :options="modelOptions"
                  :aria-label="t('subagents.editor.model')"
                  @update:model-value="form.model = $event"
                />
              </label>
              <label class="sa-field">
                <span class="sa-field-label">{{ t('subagents.editor.effort') }}</span>
                <Select
                  :model-value="form.effort"
                  :options="effortOptions"
                  :aria-label="t('subagents.editor.effort')"
                  @update:model-value="form.effort = $event"
                />
              </label>
            </div>

            <label class="sa-field">
              <span class="sa-field-label">{{ t('subagents.editor.description') }} <span class="sa-required">*</span></span>
              <Input
                v-model="form.description"
                :placeholder="t('subagents.editor.descriptionPlaceholder')"
              />
            </label>

            <div class="sa-field">
              <span class="sa-field-label">{{ t('subagents.editor.tools') }} <span class="sa-required">*</span></span>
              <div class="sa-tools-head">
                <div class="sa-tools-select">
                  <Select
                    :model-value="form.toolsMode"
                    :options="[
                      { value: 'custom', label: t('subagents.editor.toolsCustom') },
                      { value: 'all', label: t('subagents.editor.toolsAll') },
                    ]"
                    :aria-label="t('subagents.editor.tools')"
                    @update:model-value="form.toolsMode = $event as 'all' | 'custom'"
                  />
                </div>
                <span class="sa-field-hint">{{ t('subagents.editor.toolsHint') }}</span>
              </div>
              <div v-if="form.toolsMode === 'custom'" class="sa-tools-grid">
                <div v-for="tool in SUBAGENT_TOOLS" :key="tool" class="sa-tool-row">
                  <Checkbox
                    :model-value="form.tools.includes(tool)"
                    :label="tool"
                    @update:model-value="toggleTool(tool, $event)"
                  />
                  <span class="sa-tool-name">{{ tool }}</span>
                </div>
              </div>
            </div>

            <label class="sa-field">
              <span class="sa-field-label">{{ t('subagents.editor.prompt') }} <span class="sa-required">*</span></span>
              <Textarea
                v-model="form.prompt"
                :rows="7"
                :placeholder="t('subagents.editor.promptPlaceholder')"
              />
            </label>

            <label class="sa-row-switch">
              <span class="sa-field-label">{{ t('subagents.editor.injectAgentsMd') }}</span>
              <Switch v-model="form.injectAgentsMd" :label="t('subagents.editor.injectAgentsMd')" />
            </label>

            <p v-if="formError !== null" class="sa-error">{{ formError }}</p>

            <div class="sa-editor-actions">
              <Button
                v-if="editingName !== null"
                variant="outline"
                danger
                :disabled="saving"
                icon="trash"
                @click="deleteFromEditor"
              >
                {{ t('subagents.editor.delete') }}
              </Button>
              <div class="sa-editor-actions-right">
                <Button variant="primary" :loading="saving" @click="save">
                  {{ saving ? t('subagents.editor.saving') : t('subagents.editor.save') }}
                </Button>
                <Button variant="secondary" :disabled="saving" @click="closeEditor">
                  {{ t('subagents.editor.cancel') }}
                </Button>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>

    <div v-else class="sa-body">
      <div class="sa-container">
        <h1 class="sa-title">{{ t('subagents.title') }}</h1>

        <div class="sa-toolbar">
          <div class="sa-toolbar-left">
            <span class="sa-scope-chip">
              <Icon name="device-desktop" size="sm" />
              <span>{{ t('subagents.scopeLocalUser') }}</span>
              <Icon name="chevron-down" size="sm" />
            </span>
            <span class="sa-toolbar-count">{{ t('subagents.countLabel', { count: agents.length }) }}</span>
          </div>
          <div class="sa-search">
            <Icon name="search" size="sm" />
            <input
              v-model="search"
              type="search"
              :placeholder="t('subagents.searchPlaceholder')"
              :aria-label="t('subagents.searchPlaceholder')"
            />
          </div>
        </div>

        <div class="sa-list-head">
          <span class="sa-installed">{{ t('subagents.installed', { count: filteredAgents.length }) }}</span>
          <div class="sa-list-actions">
            <RefreshIconButton
              size="sm"
              :label="t('subagents.refresh')"
              :tooltip="t('subagents.refresh')"
              :loading="refreshing || loading"
              @click="onRefresh"
            />
            <Button variant="primary" icon="plus" @click="openCreate">
              {{ t('subagents.create') }}
            </Button>
          </div>
        </div>

        <div v-if="loading && !loaded" class="sa-state">{{ t('subagents.loading') }}</div>

        <div v-else-if="error !== null && !loaded" class="sa-state sa-state--error">
          <span>{{ t('subagents.loadFailed') }}: {{ error }}</span>
          <Button variant="secondary" size="xs" @click="onRefresh">{{ t('subagents.retry') }}</Button>
        </div>

        <div v-else-if="filteredAgents.length === 0" class="sa-state">
          <span>{{ search.trim() === '' ? t('subagents.emptyTitle') : t('subagents.emptySearchTitle') }}</span>
          <span class="sa-state-hint">
            {{ search.trim() === '' ? t('subagents.emptyHint') : t('subagents.emptySearchHint') }}
          </span>
        </div>

        <ul v-else class="sa-list">
          <li v-for="agent in filteredAgents" :key="agent.name" class="sa-row">
            <button type="button" class="sa-row-main" @click="openEdit(agent.name)">
              <span class="sa-avatar" :class="`sa-avatar--${agent.color ?? 'orange'}`" aria-hidden="true">
                <span /><span />
              </span>
              <span class="sa-row-text">
                <span class="sa-row-title">
                  <span class="sa-row-name">{{ agent.name }}</span>
                  <span v-if="agent.model !== undefined" class="sa-badge">{{ agent.model }}</span>
                  <span class="sa-badge">{{ toolsLabel(agent) }}</span>
                </span>
                <span class="sa-row-desc">{{ agent.description }}</span>
              </span>
            </button>
            <div class="sa-row-actions">
              <Switch
                :model-value="agent.enabled"
                :disabled="busy[agent.name] === true"
                :label="t('subagents.enableAgent')"
                @update:model-value="onToggle(agent, $event)"
              />
              <IconButton
                size="sm"
                tone="danger"
                :label="t('subagents.deleteAgent')"
                :tooltip="t('subagents.deleteAgent')"
                :disabled="busy[agent.name] === true"
                @click="askDelete(agent.name)"
              >
                <Icon name="trash" size="sm" />
              </IconButton>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <ConfirmDialog
      :open="deleteConfirmOpen"
      :title="t('subagents.editor.deleteConfirmTitle')"
      :message="deleteMessage"
      :confirm-label="t('subagents.editor.deleteConfirmAction')"
      :loading="deleting"
      variant="danger"
      size="sm"
      initial-focus="cancel"
      @update:open="(open) => { if (!open) deleteTarget = null; }"
      @confirm="confirmDelete"
      @cancel="deleteTarget = null"
    />
  </section>
</template>

<style scoped>
.sa-page {
  display: flex;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  background: var(--color-bg);
  color: var(--color-text);
  font-family: var(--font-ui);
}

.sa-topbar {
  flex: none;
  height: 48px;
}

.sa-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  scrollbar-gutter: stable;
}

.sa-container {
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: 100%;
  max-width: 928px;
  margin: 0 auto;
  padding: 24px 24px 48px;
  box-sizing: border-box;
}

.sa-title {
  margin: 0;
  font-family: var(--font-ui);
  font-size: 28px;
  font-weight: var(--weight-medium);
  line-height: 36px;
  color: var(--color-text);
}

.sa-title--editor {
  font-size: 24px;
  line-height: 32px;
}

.sa-subtitle {
  margin: 4px 0 0;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.sa-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.sa-toolbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.sa-scope-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border: var(--p-hairline) solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  font-size: var(--text-sm);
  white-space: nowrap;
}

.sa-scope-chip :deep(svg) {
  color: var(--color-text-faint);
}

.sa-toolbar-count {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  white-space: nowrap;
}

.sa-search {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 260px;
  max-width: 50%;
  height: 36px;
  padding: 0 12px;
  border: var(--p-hairline) solid var(--color-line);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-faint);
}

.sa-search input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--color-text);
  font-family: var(--font-ui);
  font-size: var(--text-sm);
}

.sa-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.sa-installed {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.sa-list-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sa-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 40px 16px;
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  text-align: center;
}

.sa-state-hint {
  color: var(--color-text-faint);
}

.sa-state--error {
  color: var(--color-danger);
}

.sa-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.sa-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--radius-xl);
  background: var(--color-surface);
}

.sa-row-main {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  flex: 1;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.sa-row-main:focus-visible {
  outline: none;
  box-shadow: var(--p-focus-ring);
  border-radius: var(--radius-md);
}

.sa-row-text {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}

.sa-row-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.sa-row-name {
  font-size: var(--text-base);
  font-weight: var(--weight-medium);
  color: var(--color-text);
}

.sa-badge {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: var(--radius-full);
  background: var(--color-fill-2);
  color: var(--color-text-muted);
  font-size: var(--text-xs);
  white-space: nowrap;
}

.sa-row-desc {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
  line-height: 20px;
}

.sa-row-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.sa-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 12px;
  color: var(--color-text-on-accent);
}

.sa-avatar > span {
  width: 4px;
  height: 12px;
  border-radius: 999px;
  background: currentColor;
}

.sa-avatar--orange { background: var(--color-orange); }
.sa-avatar--red { background: var(--color-danger); }
.sa-avatar--green { background: var(--color-success); }
.sa-avatar--teal { background: var(--color-context-assistant); }
.sa-avatar--blue { background: var(--color-accent); }
.sa-avatar--purple { background: var(--color-done); }
.sa-avatar--pink { background: var(--color-context-compaction); }
.sa-avatar--gray { background: var(--color-text-faint); }

.sa-card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 20px;
  border-radius: var(--radius-xl);
  background: var(--color-surface);
}

.sa-scope-row {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}

.sa-scope-label {
  color: var(--color-text-muted);
  font-size: var(--text-sm);
}

.sa-form-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 16px;
  align-items: start;
}

.sa-form-grid--model {
  grid-template-columns: minmax(0, 1fr) 180px;
}

.sa-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}

.sa-field-label {
  color: var(--color-text);
  font-size: var(--text-sm);
  font-weight: var(--weight-medium);
}

.sa-required {
  color: var(--color-danger);
}

.sa-field-hint {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.sa-swatches {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sa-swatch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 2px solid transparent;
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
}

.sa-swatch.is-selected {
  border-color: var(--color-text);
}

.sa-swatch-inner {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  color: var(--color-text-on-accent);
}

.sa-swatch-inner > span {
  width: 3px;
  height: 8px;
  border-radius: 999px;
  background: currentColor;
}

.sa-swatch--orange .sa-swatch-inner { background: var(--color-orange); }
.sa-swatch--red .sa-swatch-inner { background: var(--color-danger); }
.sa-swatch--green .sa-swatch-inner { background: var(--color-success); }
.sa-swatch--teal .sa-swatch-inner { background: var(--color-context-assistant); }
.sa-swatch--blue .sa-swatch-inner { background: var(--color-accent); }
.sa-swatch--purple .sa-swatch-inner { background: var(--color-done); }
.sa-swatch--pink .sa-swatch-inner { background: var(--color-context-compaction); }

.sa-tools-head {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.sa-tools-select {
  width: 220px;
  max-width: 100%;
}

.sa-tools-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 16px;
  margin-top: 4px;
}

.sa-tool-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
  color: var(--color-text);
  font-size: var(--text-sm);
  cursor: pointer;
}

.sa-tool-name {
  font-family: var(--font-mono);
  font-size: var(--text-sm);
}

.sa-row-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 40px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  background: var(--color-fill-1);
  cursor: pointer;
}

.sa-error {
  margin: 0;
  color: var(--color-danger);
  font-size: var(--text-sm);
}

.sa-editor-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.sa-editor-actions-right {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-left: auto;
}

.sa-editor-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}

@media (max-width: 720px) {
  .sa-toolbar {
    flex-direction: column;
    align-items: stretch;
  }

  .sa-search {
    width: 100%;
    max-width: none;
  }

  .sa-form-grid,
  .sa-form-grid--model {
    grid-template-columns: minmax(0, 1fr);
  }

  .sa-tools-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
