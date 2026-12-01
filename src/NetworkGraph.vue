<!-- 关系图与记忆星图共用的节点视图，数据和点击后的操作由父页面负责。 -->
<script setup lang="ts">
import { computed, ref } from 'vue';
import { f7Block, f7Button, f7Segmented } from 'framework7-vue';
const props = defineProps<{ nodes: { id: string; label: string; at?: number; kind?: string }[]; edges: { from: string; to: string; label?: string }[] }>();
const emit = defineEmits<{ choose: [id: string]; relation: [label: string] }>();
const scale = ref(100);
const focused = ref('');
// 选中节点后保留直接相连的节点，降低其他节点的显示强度。
const adjacent = computed(() => new Set(props.edges.flatMap(edge => edge.from === focused.value ? [edge.to] : edge.to === focused.value ? [edge.from] : [])));
const tone = (kind?: string) => ({ 事件: '#ffd1a4', 约定: '#9bdccb', 关系: '#c7b5ff', 偏好: '#ffaecb' }[kind ?? ''] ?? '#efc591');
function pick(id: string) {
  focused.value = id;
  emit('choose', id);
}
// 多个节点沿椭圆排开，只有一个节点时放在中心。
const positions = computed(() => Object.fromEntries(props.nodes.map((node, i) => {
  const angle = i / props.nodes.length * Math.PI * 2 - Math.PI / 2;
  return [node.id, { x: props.nodes.length === 1 ? 180 : 180 + 125 * Math.cos(angle), y: props.nodes.length === 1 ? 115 : 115 + 80 * Math.sin(angle) }];
})));
</script>
<template>
    <f7-block v-if="nodes.length" class="network">
  <svg viewBox="0 0 360 240" class="star-map" aria-label="关系网络">
    <g :transform="'translate(180 120) scale(' + scale / 100 + ') translate(-180 -120)'">
    <g v-for="edge in edges" :key="edge.from + edge.to + edge.label">
      <g v-if="positions[edge.from] && positions[edge.to]" :opacity="!focused || [edge.from, edge.to].includes(focused) ? 1 : .27" @click="edge.label && emit('relation', edge.label)">
        <line :x1="positions[edge.from].x" :y1="positions[edge.from].y" :x2="positions[edge.to].x" :y2="positions[edge.to].y" />
        <text v-if="edge.label" :x="(positions[edge.from].x + positions[edge.to].x) / 2" :y="(positions[edge.from].y + positions[edge.to].y) / 2 - 5">{{ edge.label }}</text>
      </g>
    </g>
    <g v-for="node in nodes" :key="node.id" tabindex="0" role="button" @click="pick(node.id)" @keydown.enter.prevent="pick(node.id)" @keydown.space.prevent="pick(node.id)" :aria-pressed="focused === node.id" :opacity="focused && focused !== node.id && !adjacent.has(node.id) ? .36 : 1">
      <!-- 透明圆将手机可点范围扩大到可见星点之外。 -->
      <circle :cx="positions[node.id].x" :cy="positions[node.id].y" r="18" fill="transparent" stroke="none" class="star-hit" />
      <circle :cx="positions[node.id].x" :cy="positions[node.id].y" :r="focused === node.id ? 8 : 6" :style="{ fill: tone(node.kind) }" />
      <text :x="positions[node.id].x" :y="positions[node.id].y + 20">{{ node.label.slice(0, 12) }}</text>
    </g>
    </g>
  </svg>
  <f7-segmented round aria-label="关系图视图">
    <f7-button type="button" large tonal icon-f7="minus" aria-label="缩小关系图" :disabled="scale <= 80" :aria-disabled="scale <= 80" @click="scale = Math.max(80, scale - 20)" />
    <f7-button type="button" large tonal icon-f7="plus" aria-label="放大关系图" :disabled="scale >= 180" :aria-disabled="scale >= 180" @click="scale = Math.min(180, scale + 20)" />
    <f7-button type="button" large tonal @click="scale = 100; focused = ''">重置视图</f7-button>
  </f7-segmented>
  </f7-block>
</template>







