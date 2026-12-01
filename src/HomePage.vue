<!-- 主页面：协调聊天、角色、关系、记忆档案和设置的界面交互。 -->
<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { App as NativeApp } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { Keyboard } from '@capacitor/keyboard';
import { f7, f7Actions, f7ActionsButton, f7ActionsGroup, f7ActionsLabel, f7AccordionContent, f7Badge, f7Block, f7BlockTitle, f7Button, f7Card, f7CardContent, f7Chip, f7Fab, f7FabButton, f7FabButtons, f7Icon, f7Link, f7List, f7ListInput, f7ListItem, f7Message, f7Messagebar, f7Messages, f7Navbar, f7Page, f7Popup, f7Preloader, f7Searchbar, f7Segmented, f7Toolbar } from 'framework7-vue';
import { baseUrl, discoverModels, testCompletion } from './api';
import { android, listenForProbePause, probe, probing, runProbe, stopProbe } from './background';
import { chatErrors, chatStatus, continueRound, deleteCharacter, deleteGroup, discardReply, drafts, groupMode, interruptChats, name, retryReply, send, stopResponse } from './chat';
import { uid, type Appearance, type Character, type Chat, type Message, type Model } from './domain';
import { getKey, load, save, setKey, state } from './store';
import NetworkGraph from './NetworkGraph.vue';
import { makeAvatar } from './avatar';
import { exportConversation, exportFormats, type ExportFormat } from './conversation-export';
import { archiveKey, archivedThrough, archiveStatus, localDay, organize, pauseArchive, pinMemory, recallScopes, sharedTerms, sourceName, visibleFrom } from './memory';
import { exportCharacter, importCharacter } from './character-package';

const navigation = [
  { label: '聊天', icon: 'bubble_left_bubble_right', activeIcon: 'bubble_left_bubble_right_fill' },
  { label: '角色', icon: 'person_2', activeIcon: 'person_2_fill' },
  { label: '设置', icon: 'gear_alt', activeIcon: 'gear_alt_fill' },
] as const;
const appearances = [
  { id: 'light', label: '浅色' },
  { id: 'dark', label: '深色' },
  { id: 'system', label: '跟随系统' },
] as const;
// 顶级标签、详情页面和返回来源分别记录，避免从关系图返回时丢失原会话。
const tab = ref<typeof navigation[number]['label']>('聊天');
const chatQuery = ref('');
const roleQuery = ref('');
const filters = [{label:'全部', id:'all'}, {label:'单聊', id:'direct'}, {label:'群聊', id:'group'}] as const;
const chatFilter = ref<typeof filters[number]['id']>('all');
const view = ref<'list' | 'chat' | 'new-chat' | 'character' | 'relations' | 'new-relation'>('list');
const chatId = ref('');
const motion = ref<'forward' | 'back' | 'left' | 'right'>('forward');
const relationChatId = ref('');
const characterFromRelations = ref(false);
const character = ref<Character>(emptyCharacter());
const avatarInput = ref<HTMLInputElement>();
const packageInput = ref<HTMLInputElement>();
const packageBusy = ref(false);
const pinTarget = ref<Message>();
const pinOpened = ref(false);
const auditTarget = ref<Message>();
const auditOpened = ref(false);
let hold: { timer: ReturnType<typeof setTimeout>; x: number; y: number } | undefined;
const avatarBusy = ref(false);
const characterTab = ref<'card' | 'memory'>('card');
const memoryId = ref('');
const memoryQuery = ref('');
const archiveChatId = ref('');
const archiveView = ref<'memories' | 'diaries'>('memories');
const diaryId = ref('');
const chosen = ref<string[]>([]);
const mentions = ref<string[]>([]);
const groupName = ref('');
const input = ref('');
const exporting = ref(false);
const exportOptionsOpen = ref(false);
const groupId = ref('');
const newMember = ref('');
const relation = ref({ from: '', to: '', label: '' });
const relationInfo = ref('');
const status = ref('');
const ready = ref(false);
const fatal = ref('');
const keyboard = ref(false);
const listeners: PluginListenerHandle[] = [];
const modelForm = ref({ id: '', label: '', url: '', model: '', key: '' });
const options = ref<string[]>([]);
const checking = ref(false);
const chat = computed(() => state.chats.find(item => item.id === chatId.value));
const draft = computed(() => drafts.get(chatId.value));
const group = computed(() => state.chats.find(item => item.group && !item.archiveOnly && item.id === groupId.value));
const avatarFor = (id: string) => state.characters.find(item => item.id === id)?.avatar;
const title = (item: Chat) => item.group ? item.name : name(item.members[0]);
const contains = (text: string, query: string) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
const characterRows = computed(() => state.characters.filter(item => contains(item.name, roleQuery.value)));
const chatRows = computed(() => state.chats.filter(item =>
  !item.archiveOnly &&
  (chatFilter.value === 'all' || item.group === (chatFilter.value === 'group')) &&
  contains([title(item), ...item.members.map(name), item.messages.at(-1)?.text ?? ''].join(' '), chatQuery.value),
).sort((a, b) => (b.messages.at(-1)?.at ?? 0) - (a.messages.at(-1)?.at ?? 0)));
const roleNodes = computed(() => state.characters.map(item => ({ id: item.id, label: item.name })));
// 档案页按角色筛选，可继续缩小到该角色参与的某个会话。
const archiveChats = computed(() => state.chats.filter(item => item.members.includes(character.value.id)));
const archiveChat = computed(() => archiveChats.value.find(item => item.id === archiveChatId.value));
const archiveProgress = computed(() => {
  const item = archiveChat.value;
  return item && !item.archiveOnly ? {
    count: item.messages.length - visibleFrom(item, character.value.id),
    done: archivedThrough(item, character.value.id) - visibleFrom(item, character.value.id),
    status: archiveStatus.get(archiveKey(item.id, character.value.id)),
  } : undefined;
});
const matchesArchive = (item: { owner: string; chat: string }) => item.owner === character.value.id && (!archiveChatId.value || item.chat === archiveChatId.value);
const memories = computed(() => state.memories.filter(item => matchesArchive(item) && contains([item.title, item.text, ...(item.tags ?? [])].join(' '), memoryQuery.value)).sort((a,b) => b.at-a.at));
const diaries = computed(() => state.diaries.filter(item => matchesArchive(item) && contains(item.day + ' ' + item.text, memoryQuery.value)).sort((a,b) => b.at-a.at));
const stars = computed(() => (archiveView.value === 'memories' ? memories.value.map(item => ({ ...item, label: item.title })) : diaries.value.map(item => ({ ...item, label: item.day, kind: '事件' }))).slice(0,24));
const memory = computed(() => memories.value.find(item => item.id === memoryId.value));
const diary = computed(() => diaries.value.find(item => item.id === diaryId.value));
// 星图只在同一会话内连边，依据共同来源、标签或同日文本相似度。
const edges = computed(() => stars.value.flatMap((item,i) => stars.value.slice(i+1).filter(other => item.chat === other.chat &&
  (item.sources.some(id => other.sources.includes(id)) || localDay(item.at) === localDay(other.at) && sharedTerms(item.text, other.text) >= 2 ||
    ('tags' in item && 'tags' in other && item.tags?.some(tag => other.tags?.includes(tag))))).map(other => ({ from:item.id,to:other.id }))));

function selectArchiveNode(id: string) {
  if (archiveView.value === 'memories') memoryId.value = id;
  else diaryId.value = id;
}
function sourcesFor(entry: { chat: string; owner: string; sources: string[] }) {
  const scope = state.chats.find(item => item.id === entry.chat);
  if (!scope) return [];
  const ids = new Set(entry.sources);
  return scope.messages.slice(visibleFrom(scope, entry.owner)).filter(item => ids.has(item.id));
}
const pinActors = computed(() => {
  const scope = chat.value;
  if (!scope || !pinTarget.value) return [];
  const index = scope.messages.findIndex(item => item.id === pinTarget.value?.id);
  return scope.members.filter(id => index >= visibleFrom(scope, id)).map(id => ({ id, label: name(id) }));
});
const auditEntries = computed(() => {
  const reply = auditTarget.value;
  if (!reply || !chat.value) return [];
  const scopes = recallScopes(chat.value, reply.author);
  const ids = new Set(scopes.map(item => item.id));
  return (reply.references ?? []).map(ref => {
    const memory = ref.kind === 'memory' ? state.memories.find(item => item.id === ref.id && item.owner === reply.author && ids.has(item.chat)) : undefined;
    const diary = ref.kind === 'diary' ? state.diaries.find(item => item.id === ref.id && item.owner === reply.author && ids.has(item.chat)) : undefined;
    const original = ref.kind === 'message' ? scopes.flatMap(item => item.messages.slice(visibleFrom(item, reply.author))).find(item => item.id === ref.id) : undefined;
    const entry = memory ?? diary;
    return { id: ref.id, memory, diary, sources: entry ? sourcesFor(entry) : original ? [original] : [], title: memory?.title ?? diary?.day ?? (original ? '聊天原话' : '资料已移除') };
  });
});
const sourceTime = (item: Message) => new Date(item.at).toLocaleString('zh-CN');

function openPin(item: Message) { pinTarget.value = item; pinOpened.value = true; }
function cancelHold() {
  if (hold) clearTimeout(hold.timer);
  hold = undefined;
}
function startHold(event: PointerEvent, item: Message) {
  if (event.pointerType === 'mouse') return;
  cancelHold();
  hold = { x: event.clientX, y: event.clientY, timer: setTimeout(() => { hold = undefined; openPin(item); }, 550) };
}
function moveHold(event: PointerEvent) {
  if (hold && Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > 12) cancelHold();
}
async function savePinned(actor: string) {
  if (!chat.value || !pinTarget.value) return;
  await pinMemory(chat.value, actor, pinTarget.value);
  pinOpened.value = false;
  status.value = '已保存到「' + name(actor) + '」的记忆星图。';
}
const heading = computed(() => ({
  list: tab.value,
  chat: chat.value ? title(chat.value) : '聊天',
  'new-chat': '新建会话',
  character: character.value.id ? character.value.name : '新建角色',
  relations: group.value?.name ?? '关系与群组',
  'new-relation': '添加关系',
}[view.value]));

function viewportChanged() {
  if (!android) keyboard.value = Boolean(window.visualViewport && window.innerHeight - window.visualViewport.height > 130);
}
// 先加载本机数据，再接入 Android 的返回键、键盘和前后台事件。
onMounted(async () => {
  try {
    await load();
    if (Capacitor.isNativePlatform()) {
      await listenForProbePause();
      listeners.push(await NativeApp.addListener('appStateChange', ({isActive}) => { if (!isActive) interruptChats(); }));
      listeners.push(await NativeApp.addListener('backButton', () => { if (keyboard.value) void Keyboard.hide(); else if (auditOpened.value) auditOpened.value = false; else if (pinOpened.value) pinOpened.value = false; else if (view.value !== 'list') back(); else if (tab.value !== '聊天') switchTab('聊天'); else void NativeApp.minimizeApp(); }));
      listeners.push(await Keyboard.addListener('keyboardWillShow', () => { keyboard.value = true; }));
      listeners.push(await Keyboard.addListener('keyboardDidHide', () => { keyboard.value = false; }));
    }
    window.visualViewport?.addEventListener('resize',viewportChanged);
    ready.value = true;
  } catch(error) { fatal.value = String(error); }
});
onBeforeUnmount(() => {
  cancelHold();
  window.visualViewport?.removeEventListener('resize',viewportChanged);
  for (const listener of listeners) void listener.remove();
});
// 流式草稿变化时滚动到最新消息，转场结束后再校正位置。
function scrollToLatest() {
  if (view.value !== 'chat') return;
  const content = document.querySelector('.loaceda-page .page-content');
  if (content) content.scrollTop = content.scrollHeight;
}
watch(() => [chat.value?.messages.length, draft.value?.text], () => void nextTick(scrollToLatest), {flush:'post'});
function resetContentScroll() { document.querySelector('.loaceda-page .page-content')?.scrollTo({ top: 0, behavior: 'instant' }); }

async function action(work: () => unknown) {
  status.value = '';
  try { await work(); } catch(error) { status.value = error instanceof Error ? error.message : String(error); }
}
async function setAppearance(mode: Appearance) {
  const before = state.appearance;
  state.appearance = mode;
  try { await save(); } catch (error) { state.appearance = before; throw error; }
}

// 从群聊进入的关系页回原群聊，从关系图打开的角色页回关系图。
function back() {
  status.value = '';
  motion.value = 'back';
  if (view.value === 'character' && characterFromRelations.value) {
    view.value = 'relations';
    return;
  }
  if (view.value === 'relations' && relationChatId.value && state.chats.some(item => item.id === relationChatId.value)) {
    tab.value = '聊天';
    chatId.value = relationChatId.value;
    view.value = 'chat';
    return;
  }
  view.value = 'list';
}

function switchTab(next: typeof tab.value) {
  if (tab.value === next && view.value === 'list') return;
  motion.value = navigation.findIndex(item => item.label === next) < navigation.findIndex(item => item.label === tab.value) ? 'right' : 'left';
  tab.value = next;
  view.value = 'list';
  status.value = '';
}

function openChat(item: Chat) {
  motion.value = 'forward';
  tab.value = '聊天';
  chatId.value = item.id;
  input.value = '';
  mentions.value = [];
  status.value = '';
  view.value = 'chat';
}
// 同一角色只复用一个单聊，创建角色时也走这个入口。
function direct(id: string) {
  const prior = state.chats.find(item => !item.group && !item.archiveOnly && item.members[0] === id);
  if (prior) return prior;
  const item: Chat = {id:uid(),name:name(id),group:false,members:[id],messages:[],auto:false,paused:false,wakes:{}};
  state.chats.push(item);
  return item;
}
function newChat() { motion.value = 'forward'; chosen.value = []; groupName.value = ''; view.value = 'new-chat'; }
async function createChat() {
  if (!chosen.value.length) return;
  if (chosen.value.length === 1) {
    openChat(direct(chosen.value[0]));
  } else {
    const item: Chat = {id:uid(),name:groupName.value.trim() || chosen.value.map(name).join('、'),group:true,members:[...chosen.value],messages:[],auto:false,paused:false,wakes:{}};
    state.chats.push(item);
    openChat(item);
  }
  await save();
}
function toggle(list: string[], id: string, checked: boolean) { return checked ? [...new Set([...list,id])] : list.filter(item=>item!==id); }
function checked(event: Event) { return (event.target as HTMLInputElement).checked; }
function openExportOptions() {
  if (!chat.value || exporting.value) return;
  if (!chat.value.messages.length) {
    status.value = '这段会话还没有可导出的消息。';
    return;
  }
  status.value = '';
  exportOptionsOpen.value = true;
}

async function exportCurrentChat(format: ExportFormat) {
  const item = chat.value;
  if (!item || exporting.value) return;
  exporting.value = true;
  try { await action(() => exportConversation(item, title(item), name, format)); }
  finally { exporting.value = false; }
}

async function post() {
  if (!chat.value || !input.value.trim()) return;
  const text = input.value;
  const targets = mentions.value;
  input.value = ''; mentions.value = [];
  await send(chat.value,text,targets);
}
function emptyCharacter(): Character { return {id:'',name:'',persona:'',model:''}; }
async function selectPackage(event: Event) {
  const field = event.target as HTMLInputElement;
  const file = field.files?.[0];
  field.value = '';
  if (!file || packageBusy.value) return;
  packageBusy.value = true;
  try {
    const actor = await importCharacter(file);
    editCharacter(actor.id);
    status.value = '已导入角色和档案，并创建单聊。';
  } finally { packageBusy.value = false; }
}
function confirmCharacterExport() {
  const actor = state.characters.find(item => item.id === character.value.id);
  if (!actor || packageBusy.value) return;
  f7.dialog.confirm('文件将包含已保存的人设、头像、记忆卡、日记及它们引用的聊天原话。请确认分享对象。', '导出角色包', () => void action(async () => {
    packageBusy.value = true;
    try { await exportCharacter(actor); }
    finally { packageBusy.value = false; }
  }));
}
function editCharacter(id = '') {
  motion.value = 'forward';
  characterFromRelations.value = view.value === 'relations';
  tab.value = '角色';
  character.value = {...(state.characters.find(item=>item.id===id) ?? emptyCharacter())};
  characterTab.value = 'card'; memoryId.value = ''; memoryQuery.value = ''; archiveChatId.value = ''; archiveView.value = 'memories'; diaryId.value = ''; view.value = 'character';
}
async function selectAvatar(event: Event) {
  const field = event.target as HTMLInputElement;
  const file = field.files?.[0];
  field.value = '';
  if (!file || avatarBusy.value) return;
  const draftCharacter = character.value;
  avatarBusy.value = true;
  try {
    await action(async () => {
      const avatar = await makeAvatar(file);
      if (character.value === draftCharacter) draftCharacter.avatar = avatar;
    });
  } finally {
    avatarBusy.value = false;
  }
}

async function saveCharacter() {
  if (avatarBusy.value) return;
  const displayName = character.value.name.trim();
  if (!displayName) { status.value = '请输入角色名字。'; return; }
  const data = {...character.value,name:displayName,id:character.value.id || uid()};
  const index = state.characters.findIndex(item=>item.id===data.id);
  if (index < 0) { state.characters.push(data); direct(data.id); }
  else state.characters[index] = data;
  character.value = data;
  await save();
  back();
}
function removeCharacter() {
  const { id, name: label } = character.value;
  const count = state.chats.filter(item=>item.members.includes(id)).length;
  f7.dialog.confirm('删除角色将同时删除它参与的 ' + count + ' 个单聊或群聊，以及相关记忆和关系。此操作无法撤销。','删除 ' + label, () => void action(async()=>{ await deleteCharacter(id); back(); }));
}
function network(id = '') {
  motion.value = 'forward';
  if (view.value !== 'relations') relationChatId.value = view.value === 'chat' ? chatId.value : '';
  groupId.value = id;
  relationInfo.value = '';
  newMember.value = '';
  view.value = 'relations';
}
function removeGroup() {
  const target = group.value;
  if (!target) return;
  f7.dialog.confirm(
    '此群聊的消息和记忆将删除，无法撤销。群成员和他们的其他会话会保留。',
    '删除群聊「' + target.name + '」',
    () => void action(async () => {
      await deleteGroup(target.id);
      if (groupId.value === target.id) {
        groupId.value = '';
        relationInfo.value = '';
      }
      if (relationChatId.value === target.id) {
        relationChatId.value = '';
        if (view.value === 'relations') back();
      }
    }),
  );
}

// 把当前消息数作为入群起点，新角色的上下文从下一条消息开始。
async function addMember() {
  const item = group.value;
  if (!item || !newMember.value || item.members.includes(newMember.value)) return;
  (item.joined ??= {})[newMember.value] = item.messages.length;
  item.members.push(newMember.value); newMember.value = '';
  await save();
}
function newRelation() {
  f7.fab.close();
  motion.value = 'forward';
  relation.value = { from: '', to: '', label: '' };
  view.value = 'new-relation';
}
async function saveRelation() {
  const {from,to,label} = relation.value;
  if (!from || !to || from === to || !label.trim()) { status.value = '请选择两个不同角色，并填写关系。'; return; }
  const found = state.relations.find(item=>(item.from===from && item.to===to)||(item.from===to && item.to===from));
  if (found) found.label = label.trim();
  else state.relations.push({id:uid(),from,to,label:label.trim()});
  relation.value.label = '';
  await save();
  network();
}
function editModel(model?: Model) {
  modelForm.value = model ? {...model,key:''} : {id:'',label:'',url:'',model:'',key:''};
  options.value = model ? [model.model] : [];
  status.value = '';
}
// 只在地址一致时复用旧密钥，修改端点后须重新提供凭据。
async function effectiveKey() {
  const form = modelForm.value;
  const previous = state.models.find(item => item.id === form.id);
  return form.key.trim() || (previous && baseUrl(previous.url) === baseUrl(form.url) ? await getKey(previous.id) : '');
}
// 先查可用模型，用户选择检查 API 时再发起一次简短的聊天请求。
async function checkApi(chatCheck = false) {
  checking.value = true;
  try {
    const form = modelForm.value;
    const key = await effectiveKey();
    const available = await discoverModels(form.url,key);
    options.value = available;
    if (!available.includes(form.model)) form.model = available[0] ?? '';
    if (chatCheck && form.model) await testCompletion(form.url,key,form.model);
    status.value = chatCheck && form.model ? '模型列表和聊天接口均正常。' : '模型列表接口正常，找到 ' + available.length + ' 个模型。';
  } finally { checking.value = false; }
}
async function saveModel() {
  const form = modelForm.value;
  if (!form.model || !options.value.includes(form.model)) { status.value = '请先获取并选择模型。'; return; }
  const key = await effectiveKey();
  const data = {id:form.id || uid(),label:form.label.trim() || form.model,url:baseUrl(form.url,key),model:form.model};
  await setKey(data.id,key);
  const index = state.models.findIndex(item => item.id === data.id);
  if (index < 0) state.models.push(data); else state.models[index] = data;
  state.defaultModel ||= data.id;
  modelForm.value = {...data,key:''};
  await save();
  status.value = '模型已保存。';
}
function changeCredential(field:'url'|'key', value: string) {
  modelForm.value[field] = value;
  options.value = [];
  modelForm.value.model = '';
}
</script>

<template>
  <f7-page class="loaceda-page" :class="{ 'keyboard-open': keyboard, 'with-main-tabs': view === 'list' && !keyboard }">
    <f7-navbar :title="heading" :back-link="view === 'list' ? false : view === 'chat' ? '返回会话' : '返回'" back-link-show-text @back:click="back">
      <template #right>
        <f7-link v-if="ready && view === 'list' && tab === '聊天'" text="新建群聊" icon-f7="plus" @click="newChat" />
        <f7-link v-if="view === 'chat' && chat" icon-f7="square_arrow_up" aria-label="导出对话" :disabled="exporting" tooltip="导出对话" @click="openExportOptions" />
        <f7-link v-if="view === 'chat' && chat?.group" @click="network(chat.id)">群组</f7-link>
      </template>
    </f7-navbar>
    <f7-toolbar v-if="view === 'list' && !keyboard" bottom tabbar icons class="main-tabs">
      <f7-link v-for="item in navigation" :key="item.label" :href="false" tab-link
        :tab-link-active="tab === item.label" :text="item.label" :icon-f7="tab === item.label ? item.activeIcon : item.icon"
        :aria-current="tab === item.label ? 'page' : undefined" :aria-label="item.label" role="button" tabindex="0"
        @click="switchTab(item.label)" @keydown.enter.prevent="switchTab(item.label)" @keydown.space.prevent="switchTab(item.label)" />
    </f7-toolbar>
    <!-- 角色页使用 Framework7 的浮动菜单统一承载新增操作。 -->
    <f7-fab v-if="ready && view === 'list' && tab === '角色' && !keyboard" position="right-bottom" :href="true" class="role-fab" aria-label="角色操作">
      <f7-icon f7="plus" size="32" />
      <f7-icon f7="xmark" size="26" />
      <f7-fab-buttons position="top">
        <f7-fab-button label="添加角色" fab-close @click="f7.fab.close(); editCharacter()"><f7-icon f7="person_badge_plus" size="28" /></f7-fab-button>
        <f7-fab-button label="添加关系" fab-close @click="newRelation"><f7-icon f7="link" size="28" /></f7-fab-button>
      </f7-fab-buttons>
    </f7-fab>

    <f7-block v-if="fatal || status" strong inset role="status">{{ fatal || status }}</f7-block>
    <f7-block v-if="!ready && !fatal"><f7-preloader /> 正在读取本机资料…</f7-block>
    <Transition :name="`page-${motion}`" mode="out-in" @before-enter="resetContentScroll" @after-enter="scrollToLatest">
    <f7-block v-if="ready" :key="view + '/' + tab" class="workspace" :class="{ 'role-workspace': view === 'list' && tab === '角色' }" :padding="false">
      <template v-if="view === 'list' && tab === '聊天'">
        <template v-if="state.chats.length">
          <f7-searchbar  custom-search :disable-button="false" :backdrop="false" placeholder="搜索会话" v-model:value="chatQuery" />
          <f7-block >
            <f7-segmented strong round aria-label="会话类型">
              <f7-button v-for="filter in filters" :key="filter.id" :active="chatFilter === filter.id" :aria-pressed="chatFilter === filter.id" @click="chatFilter = filter.id">{{ filter.label }}</f7-button>
            </f7-segmented>
          </f7-block>
        </template>
        <f7-card v-if="!state.chats.length" outline class="empty-card" title="开启第一段对话">
          <f7-card-content padding>
            <svg class="empty-illustration" viewBox="0 0 240 136" aria-hidden="true">
              <rect x="55" y="29" width="66" height="66" class="shape-red" transform="rotate(-12 88 62)" />
              <rect x="106" y="78" width="81" height="15" class="shape-ink" transform="rotate(-12 146 85)" />
              <circle cx="157" cy="43" r="15" class="shape-blue" />
            </svg>
            <p>创建一个角色，单聊会自动出现在这里。</p>
            <f7-button large fill @click="editCharacter()">创建角色</f7-button>
          </f7-card-content>
        </f7-card>
        <f7-block v-else-if="!chatRows.length" >没有匹配的会话。</f7-block>
        <f7-list v-else media-list strong inset dividers>
          <f7-list-item v-for="item in chatRows" :key="item.id" :link="true" :href="false" :title="title(item)" :subtitle="item.messages.at(-1)?.text.slice(0,80) || (item.group ? item.members.map(name).join('、') : '还没有消息')" @click="openChat(item)">
            <template #media>
              <img v-if="!item.group && avatarFor(item.members[0])" :src="avatarFor(item.members[0])" class="role-avatar" alt="" />
              <f7-icon v-else :f7="item.group ? 'person_2_fill' : 'person_crop_circle'" size="27" aria-hidden="true" />
            </template>
            <template v-if="item.group" #after><f7-badge>群聊</f7-badge></template>
          </f7-list-item>
        </f7-list>
      </template>

      <template v-else-if="view === 'new-chat'">
        <f7-block-title>选择聊天角色</f7-block-title>
        <f7-list strong inset dividers>
          <f7-list-item v-for="actor in state.characters" :key="actor.id" checkbox :title="actor.name" :checked="chosen.includes(actor.id)" @change="chosen = toggle(chosen, actor.id, checked($event))" />
          <f7-list-input v-if="chosen.length > 1" label="群聊名称" placeholder="由角色名字自动生成" v-model:value="groupName" />
        </f7-list>
        <f7-block><f7-button v-if="state.characters.length" large fill :disabled="!chosen.length" @click="action(createChat)">{{ chosen.length > 1 ? '创建群聊' : '开始单聊' }}</f7-button><f7-button v-else large fill @click="editCharacter()">创建角色</f7-button></f7-block>
      </template>

      <template v-else-if="view === 'chat' && chat">
        <f7-block v-if="chat.group" class="group-controls">
          <f7-button large :fill="!chat.auto" @click="action(() => groupMode(chat!,false,false))">@ 点名</f7-button>
          <f7-button large :fill="chat.auto && !chat.paused" @click="action(() => groupMode(chat!,true,chat!.auto && !chat!.paused))">{{ chat.auto && !chat.paused ? '暂停闲聊' : '自主闲聊' }}</f7-button>
          <f7-button large outline :disabled="!chat.messages.length || !!draft || !!chatStatus.get(chat.id) || !!chat.recovery" @click="continueRound(chat)">继续一轮</f7-button>
          <f7-button v-for="id in chat.members" :key="id" :fill="mentions.includes(id)" @click="mentions = toggle(mentions,id,!mentions.includes(id))">@{{ name(id) }}</f7-button>
        </f7-block>
        <f7-block v-if="chatErrors.get(chat.id)" strong inset role="alert">{{ chatErrors.get(chat.id) }}</f7-block>
        <f7-messages :auto-layout="false" :scroll-messages="false">
          <f7-message v-for="item in chat.messages" :key="item.id" :type="item.author ? 'received' : 'sent'" :name="item.author ? name(item.author) : undefined" :avatar="item.author ? avatarFor(item.author) : undefined" :first="true" :last="true" :tail="true">
            <template #text><div @contextmenu.prevent="cancelHold(); openPin(item)" @pointerdown="startHold($event, item)" @pointermove="moveHold" @pointerup="cancelHold" @pointercancel="cancelHold" @pointerleave="cancelHold">{{ item.text }}</div></template>
            <template #footer>
              <f7-link v-if="item.references?.length" @click="auditTarget = item; auditOpened = true">召回资料 · {{ item.references.length }}</f7-link>
              <f7-link icon-f7="ellipsis_circle" aria-label="消息操作" @click="openPin(item)" />
            </template>
          </f7-message>
          <f7-message v-if="draft" type="received" :name="name(draft.actor)" :avatar="avatarFor(draft.actor)" :first="true" :last="true" :tail="true" :typing="!draft.text"><template v-if="draft.text" #text>{{ draft.text }}</template></f7-message>
          <f7-message v-else-if="chat.recovery?.partial" type="received" :name="name(chat.recovery.actor) + ' · 未完成'" :avatar="avatarFor(chat.recovery.actor)" :text="chat.recovery.partial" />
        </f7-messages>
        <f7-block v-if="draft || chatStatus.get(chat.id)" class="response-status" role="status"><span>{{ chatStatus.get(chat.id) || (draft?.text ? '正在回复' : '等待模型回复…') }}</span><f7-button @click="stopResponse(chat!.id)">停止回复</f7-button></f7-block>
        <f7-block v-else-if="chat.recovery" class="response-status" strong inset>
          <span>「{{ name(chat.recovery.actor) }}」的回复中断</span>
          <f7-button v-if="chat.recovery.partial" large fill @click="retryReply(chat!, true)">续写</f7-button>
          <f7-button large outline @click="retryReply(chat!, false)">重试回复</f7-button>
          <f7-button large @click="action(() => discardReply(chat!))">放弃回复</f7-button>
        </f7-block>
      </template>

      <template v-else-if="view === 'list' && tab === '角色'">
        <f7-searchbar v-if="state.characters.length"  custom-search :disable-button="false" :backdrop="false" placeholder="搜索角色" v-model:value="roleQuery" />
        <f7-list v-if="characterRows.length" media-list strong inset dividers>
          <f7-list-item v-for="actor in characterRows" :key="actor.id" :link="true" :href="false" :title="actor.name" :subtitle="actor.persona.trim().split('\n')[0].slice(0,60) || '打开角色卡与记忆星图'" @click="editCharacter(actor.id)">
            <template #media>
              <img v-if="actor.avatar" :src="actor.avatar" class="role-avatar" alt="" />
              <f7-icon v-else f7="person_crop_circle" size="27" aria-hidden="true" />
            </template>
          </f7-list-item>
        </f7-list>
        <f7-card v-else-if="!state.characters.length" outline class="empty-card" title="还没有角色">
          <f7-card-content padding>
            <svg class="empty-illustration" viewBox="0 0 240 136" aria-hidden="true">
              <rect x="64" y="30" width="63" height="63" class="shape-ink" transform="rotate(11 95 61)" />
              <rect x="130" y="29" width="31" height="31" class="shape-red" transform="rotate(11 145 44)" />
              <rect x="116" y="91" width="67" height="11" class="shape-blue" transform="rotate(-19 149 96)" />
            </svg>
            <p>点右下角的加号创建角色。</p>
          </f7-card-content>
        </f7-card>
        <f7-block v-else>没有匹配的角色。</f7-block>
      </template>

      <template v-else-if="view === 'character'">
        <f7-block v-if="character.id">
          <f7-segmented strong round aria-label="角色详情">
            <f7-button large :active="characterTab==='card'" :aria-pressed="characterTab==='card'" @click="characterTab='card'">角色卡</f7-button>
            <f7-button large :active="characterTab==='memory'" :aria-pressed="characterTab==='memory'" @click="characterTab='memory'">记忆星图</f7-button>
          </f7-segmented>
        </f7-block>
        <Transition name="detail-switch" mode="out-in">
        <f7-block :key="characterTab" class="detail-content" :padding="false">
        <template v-if="characterTab === 'card'">
          <f7-block-title>基本信息</f7-block-title>
          <f7-list strong inset>
            <f7-list-item title="角色头像">
              <template #media>
                <img v-if="character.avatar" :src="character.avatar" class="role-avatar role-avatar-preview" alt="头像预览" />
                <f7-icon v-else f7="person_crop_circle" size="52" aria-hidden="true" />
              </template>
              <template #after>
                <input ref="avatarInput" type="file" accept="image/jpeg,image/png,image/webp" hidden @change="selectAvatar" />
                <f7-button outline :disabled="avatarBusy" @click="avatarInput?.click()">{{ avatarBusy ? '处理中…' : character.avatar ? '更换' : '选择头像' }}</f7-button>
                <f7-button v-if="character.avatar" :disabled="avatarBusy" @click="delete character.avatar">移除</f7-button>
              </template>
            </f7-list-item>
          </f7-list>
          <f7-list strong inset dividers>
            <f7-list-input label="名字" placeholder="给角色取个名字" v-model:value="character.name" />
            <f7-list-input label="模型" type="select" v-model:value="character.model"><option value="">默认模型</option><option v-for="model in state.models" :key="model.id" :value="model.id">{{ model.label }}</option></f7-list-input>
          </f7-list>
          <f7-block-title>角色设定</f7-block-title>
          <f7-list strong inset class="persona-editor">
            <f7-list-input label="人设、背景和语气" type="textarea" :input-style="{height:'216px'}" placeholder="这个角色是谁？有什么经历？平时怎么说话？" v-model:value="character.persona" />
          </f7-list>
          <f7-block class="stack">
            <f7-button large round fill :disabled="avatarBusy" @click="action(saveCharacter)">保存角色</f7-button>
            <input ref="packageInput" type="file" accept=".json,application/json" hidden @change="action(() => selectPackage($event))">
            <f7-button v-if="!character.id" large round outline :disabled="packageBusy" @click="packageInput?.click()">导入角色包</f7-button>
            <f7-button v-else large round outline :disabled="packageBusy" @click="confirmCharacterExport">导出角色包</f7-button>
            <f7-button v-if="character.id" large round outline @click="action(async()=>{ openChat(direct(character.id)); await save(); })">开始单聊</f7-button>
            <f7-button v-if="character.id" large color="red" @click="removeCharacter">删除角色</f7-button>
          </f7-block>
        </template>
        <template v-else>
                    <f7-block>
            <f7-segmented strong round aria-label="记忆档案">
              <f7-button :active="archiveView === 'memories'" @click="archiveView = 'memories'">记忆卡</f7-button>
              <f7-button :active="archiveView === 'diaries'" @click="archiveView = 'diaries'">日记</f7-button>
            </f7-segmented>
          </f7-block>
          <f7-list strong inset>
            <f7-list-input label="档案来源" type="select" v-model:value="archiveChatId">
              <option value="">全部会话</option><option v-for="item in archiveChats" :key="item.id" :value="item.id">{{ item.archiveOnly ? '导入档案 · ' + (item.group ? item.name : '单聊') : (item.group ? item.name : '单聊') }}</option>
            </f7-list-input>
          </f7-list>
          <f7-block v-if="archiveChat && archiveProgress" strong inset>
            <p>已整理 {{ archiveProgress.done }} / {{ archiveProgress.count }} 条消息</p>
            <p v-if="archiveProgress.status?.error" role="status">{{ archiveProgress.status.error }}</p>
            <f7-button v-if="archiveProgress.status?.running" large outline @click="pauseArchive(archiveChat!.id, character.id)">暂停整理</f7-button>
            <f7-button v-else large outline :disabled="archiveProgress.done >= archiveProgress.count" @click="organize(archiveChat!, character, true)">整理未处理记录</f7-button>
          </f7-block>
          <!-- 星图和列表共用档案筛选结果，条目详情再按来源 ID 读取原话。 -->
          <f7-searchbar custom-search :disable-button="false" :backdrop="false" :placeholder="archiveView === 'memories' ? '搜索记忆' : '搜索日记'" v-model:value="memoryQuery" />
          <f7-block v-if="!stars.length">暂无匹配的记忆。</f7-block>
          <NetworkGraph v-else :nodes="stars" :edges="edges" @choose="selectArchiveNode" />
          <f7-list v-if="archiveView === 'memories'" strong inset dividers><f7-list-item v-for="item in memories" :key="item.id" :link="true" :href="false" :title="item.title" :after="item.kind" @click="memoryId=item.id" /></f7-list>
          <f7-card v-if="archiveView === 'memories' && memory" :title="memory.title" outline>
            <f7-list><f7-list-input label="标题" v-model:value="memory.title" @change="action(save)" /><f7-list-input label="摘要" type="textarea" v-model:value="memory.text" @change="action(save)" /></f7-list>
            <f7-block><p v-for="item in sourcesFor(memory)" :key="item.id">{{ sourceName(item) }} · {{ sourceTime(item) }}<br>{{ item.text }}</p><f7-button large color="red" @click="action(async()=>{state.memories=state.memories.filter(item=>item.id!==memoryId); memoryId=''; await save();})">删除记忆</f7-button></f7-block>
          </f7-card>
          <template v-if="archiveView === 'diaries'">
            <f7-list strong inset dividers>
              <f7-list-item v-for="item in diaries" :key="item.id" :link="true" :href="false" :title="item.day" :after="state.chats.find(entry=>entry.id===item.chat)?.group ? state.chats.find(entry=>entry.id===item.chat)?.name : '单聊'" @click="diaryId=item.id" />
            </f7-list>
            <f7-card v-if="diary" :title="diary.day" outline>
              <f7-card-content>
                <p>{{ diary.text }}</p>
                <f7-list><f7-list-item accordion-item title="查看原始对话">
                  <f7-accordion-content><f7-block><p v-for="item in sourcesFor(diary)" :key="item.id">{{ sourceName(item) }} · {{ sourceTime(item) }}<br>{{ item.text }}</p></f7-block></f7-accordion-content>
                </f7-list-item></f7-list>
              </f7-card-content>
            </f7-card>
          </template>
        </template>
        </f7-block>
        </Transition>
      </template>

      <template v-else-if="view === 'relations'">
        <f7-list strong inset><f7-list-item v-for="item in state.chats.filter(item=>item.group)" :key="item.id" :link="true" :href="false" :title="item.name" @click="network(item.id)" /></f7-list>
        <f7-block v-if="group" class="stack"><NetworkGraph :nodes="roleNodes.filter(item=>group?.members.includes(item.id))" :edges="state.relations.filter(item=>group?.members.includes(item.from)&&group?.members.includes(item.to))" @choose="editCharacter" @relation="relationInfo=$event" /><f7-button large fill @click="openChat(group)">进入群聊</f7-button></f7-block>
        <f7-block v-else><NetworkGraph :nodes="roleNodes" :edges="state.relations" @choose="editCharacter" @relation="relationInfo=$event" /></f7-block>
        <f7-block v-if="relationInfo">{{ relationInfo }}</f7-block>
        <f7-list v-if="group" strong inset><f7-list-input label="添加群成员" type="select" v-model:value="newMember"><option value="">选择角色</option><option v-for="actor in state.characters.filter(item=>!group?.members.includes(item.id))" :key="actor.id" :value="actor.id">{{ actor.name }}</option></f7-list-input><f7-list-item><f7-button large fill :disabled="!newMember" @click="action(addMember)">添加成员</f7-button></f7-list-item></f7-list>
        <f7-block v-if="group">
          <f7-button large outline color="red" @click="removeGroup">删除群聊</f7-button>
        </f7-block>
      </template>

      <template v-else-if="view === 'new-relation'">
        <f7-block v-if="state.characters.length < 2" strong inset>
          <p>添加关系需要至少两个角色。</p>
          <f7-button large fill @click="editCharacter()">添加角色</f7-button>
        </f7-block>
        <template v-else>
        <f7-list strong inset dividers>
          <f7-list-input label="角色一" type="select" v-model:value="relation.from"><option value="">选择角色</option><option v-for="actor in state.characters" :key="actor.id" :value="actor.id">{{ actor.name }}</option></f7-list-input>
          <f7-list-input label="角色二" type="select" v-model:value="relation.to"><option value="">选择角色</option><option v-for="actor in state.characters" :key="actor.id" :value="actor.id">{{ actor.name }}</option></f7-list-input>
          <f7-list-input label="关系" v-model:value="relation.label" />
          <f7-list-item><f7-button large fill @click="action(saveRelation)">保存关系</f7-button></f7-list-item>
          <f7-list-item v-if="state.relations.length"><f7-button large outline @click="network()">查看关系图</f7-button></f7-list-item>
        </f7-list>
        </template>
      </template>

      <template v-else-if="tab === '设置'">
        <f7-card >
          <f7-list dividers>
            <f7-list-item title="应用主题" :after="appearances.find(item => item.id === state.appearance)?.label ?? '跟随系统'">
              <template #media><f7-icon f7="circle_lefthalf_fill" size="22" /></template>
            </f7-list-item>
          </f7-list>
          <f7-block>
            <f7-segmented strong round aria-label="应用主题">
              <f7-button v-for="mode in appearances" :key="mode.id" large :active="state.appearance === mode.id" :aria-pressed="state.appearance === mode.id" @click="action(() => setAppearance(mode.id))">{{ mode.label }}</f7-button>
            </f7-segmented>
          </f7-block>
        </f7-card>
        <f7-block-title>模型与接口</f7-block-title>
        <f7-card title="模型 API" outline >
          <f7-list strong inset dividers>
            <f7-list-item v-for="model in state.models" :key="model.id" :link="true" :href="false" :title="model.label" :after="model.id === state.defaultModel ? '默认' : undefined" @click="editModel(model)" />
            <f7-list-item :link="true" :href="false" title="添加模型配置" @click="editModel()" />
            <f7-list-input label="Base URL" type="url" placeholder="https://example.com/v1" :value="modelForm.url" @input="changeCredential('url', $event.target.value)" />
            <f7-list-input label="模型 API Key" type="password" autocomplete="off" :value="modelForm.key" @input="changeCredential('key', $event.target.value)" />
            <f7-list-input v-if="options.length" label="可用模型" type="select" v-model:value="modelForm.model"><option v-for="id in options" :key="id" :value="id">{{ id }}</option></f7-list-input>
            <f7-list-input label="配置名称（可选）" v-model:value="modelForm.label" />
          </f7-list>
          <f7-block class="stack">
            <f7-button large outline :disabled="checking || !modelForm.url" @click="action(()=>checkApi())">{{ checking ? '正在连接…' : '获取可用模型' }}</f7-button>
            <f7-button large outline :disabled="checking || !modelForm.url" @click="action(()=>checkApi(true))">检查 API</f7-button>
            <f7-button large fill :disabled="checking || !modelForm.model" @click="action(saveModel)">保存模型</f7-button>
          </f7-block>
          <f7-list v-if="state.models.length" strong inset><f7-list-input label="默认模型" type="select" v-model:value="state.defaultModel" @change="action(save)"><option v-for="model in state.models" :key="model.id" :value="model.id">{{ model.label }}</option></f7-list-input></f7-list>
        </f7-card>
        <f7-card title="使用情况" outline ><f7-block class="usage-chips"><f7-chip :text="state.usage.calls + ' 次模型调用'" /><f7-chip :text="state.usage.tokens + ' tokens'" /></f7-block></f7-card>
        <f7-list v-if="android" accordion-list strong inset class="diagnostics">
          <f7-list-item accordion-item title="后台诊断">
            <f7-accordion-content><f7-block class="stack">
              <p>切到后台会暂停会话。可在此测试锁屏执行。</p>
              <f7-button large outline :disabled="probing" @click="action(()=>runProbe(false))">测试后台计时</f7-button>
              <f7-button large outline :disabled="probing || !state.defaultModel" @click="action(()=>runProbe(true))">测试后台模型请求</f7-button>
              <f7-button v-if="probing" large @click="action(stopProbe)">暂停测试</f7-button>
              <p v-if="probe" role="status">{{ probe }}</p>
            </f7-block></f7-accordion-content>
          </f7-list-item>
        </f7-list>
      </template>
    </f7-block>
    </Transition>
    <f7-actions v-model:opened="exportOptionsOpen">
      <f7-actions-group>
        <f7-actions-label>导出对话</f7-actions-label>
        <f7-actions-button v-for="format in exportFormats" :key="format.id" @click="exportCurrentChat(format.id)">{{ format.label }}</f7-actions-button>
      </f7-actions-group>
      <f7-actions-group><f7-actions-button strong>取消</f7-actions-button></f7-actions-group>
    </f7-actions>
    <f7-actions v-model:opened="pinOpened">
      <f7-actions-group>
        <f7-actions-label>{{ pinActors.length ? '将这条消息存为记忆卡' : '没有角色能读取这条消息' }}</f7-actions-label>
        <f7-actions-button v-for="actor in pinActors" :key="actor.id" @click="action(() => savePinned(actor.id))">保存给 {{ actor.label }}</f7-actions-button>
      </f7-actions-group>
      <f7-actions-group><f7-actions-button strong>取消</f7-actions-button></f7-actions-group>
    </f7-actions>
    <f7-popup v-model:opened="auditOpened">
      <f7-page>
        <f7-navbar title="本轮召回资料"><template #right><f7-link @click="auditOpened = false">关闭</f7-link></template></f7-navbar>
        <f7-block>这些资料随聊天上下文一同发送给模型。</f7-block>
        <f7-list strong inset>
          <f7-list-item v-for="entry in auditEntries" :key="entry.id" accordion-item :title="entry.title" :after="entry.memory ? '记忆卡' : entry.diary ? '日记' : undefined">
            <f7-accordion-content>
              <f7-list v-if="entry.memory">
                <f7-list-input label="标题" v-model:value="entry.memory.title" @change="action(save)" />
                <f7-list-input label="摘要" type="textarea" v-model:value="entry.memory.text" @change="action(save)" />
              </f7-list>
              <f7-block v-if="entry.memory || entry.diary || entry.sources.length" class="memory-sources">
                <p v-if="entry.diary">{{ entry.diary.text }}</p>
                <p v-if="!entry.sources.length">没有可查看的原消息。</p>
                <p v-for="item in entry.sources" :key="item.id"><strong>{{ sourceName(item) }} · {{ sourceTime(item) }}</strong><br>{{ item.text }}</p>
                <f7-button v-if="entry.memory" large outline @click="action(async () => { await save(); auditOpened = false; status = '已保存记忆修改。'; })">保存修改</f7-button>
              </f7-block>
            </f7-accordion-content>
          </f7-list-item>
        </f7-list>
      </f7-page>
    </f7-popup>
    <f7-messagebar v-if="view === 'chat' && chat" slot="fixed" v-model:value="input" placeholder="输入消息">
      <template #inner-end><f7-button large fill class="send-button" :disabled="!input.trim() || !!chat.recovery" @click="action(post)">发送</f7-button></template>
    </f7-messagebar>
  </f7-page>
</template>















