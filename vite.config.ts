// Vite 构建配置：使用 Vue 插件编译单文件组件。
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
});
