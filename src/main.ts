// Web 与 Android WebView 共用入口：加载 Framework7、图标和应用样式。
import { createApp } from 'vue';
import Framework7 from 'framework7/bundle';
import Framework7Vue from 'framework7-vue/bundle';
import 'framework7/css/bundle';
import 'framework7-icons/css/framework7-icons.css';
import App from './App.vue';
import './screen.css';

// 先注册 Vue 组件适配层，再挂载根组件。
Framework7.use(Framework7Vue);
createApp(App).mount('#app');

