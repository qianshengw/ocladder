<!-- 应用外壳：提供 Framework7 主视图、主题和对话框的全局配置。 -->
<script setup lang="ts">
import { watch } from 'vue';
import { state } from './store';
import { f7App, f7ready, f7View } from 'framework7-vue';
import HomePage from './HomePage.vue';

// Framework7 初始化后再应用已保存的主题，auto 随系统切换。
watch(() => state.appearance, mode => f7ready(app => app.setDarkMode(mode === 'system' ? 'auto' : mode === 'dark')));
</script>

<template>
  <f7-app name="ocLadder" theme="md" :colors="{primary:'#5753a5'}" :dark-mode="'auto'" :dialog="{buttonOk:'确认删除',buttonCancel:'取消'}">
    <f7-view main>
      <HomePage />
    </f7-view>
  </f7-app>
</template>



