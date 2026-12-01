// Android 后台诊断：用前台服务通知观察锁屏后的计时或模型请求。
import { ForegroundService } from '@capawesome-team/capacitor-android-foreground-service';
import { Capacitor } from '@capacitor/core';
import { ref } from 'vue';
import { complete, modelFor } from './api';

export const android = Capacitor.getPlatform() === 'android';
export const probe = ref('');
export const probing = ref(false);
let active: AbortController | undefined;

export async function stopProbe() {
  if (!active) return;
  active.abort();
  probe.value = '测试已暂停。';
  await ForegroundService.stopForegroundService();
}

export async function listenForProbePause() {
  if (android) await ForegroundService.addListener('buttonClicked', event => {
    if (event.buttonId === 8202) void stopProbe().catch(error => { probe.value = String(error); });
  });
}

export async function runProbe(modelRequests: boolean) {
  if (active || !android) return;
  if (modelRequests) modelFor();
  const permission = await ForegroundService.requestPermissions();
  if (permission.display !== 'granted') throw new Error('请允许 ocLadder 显示通知，以便从通知暂停测试。');
  const controller = new AbortController();
  active = controller;
  probing.value = true;
  const { signal } = controller;
  // 通知内的暂停操作与设置页共用同一个取消信号。
  const notification = { id: 8201, title: 'ocLadder 后台测试', body: '可以锁屏。测试仅执行当前选定的诊断。', smallIcon: 'ic_launcher_background', buttons: [{ id: 8202, title: '暂停测试' }], silent: true };
  try {
    await ForegroundService.startForegroundService(notification);
    probe.value = '测试已开始。请在 15 秒内锁屏，预计两步完成后更新通知。';
    // 分两次更新通知，便于区分一次性执行和连续执行。
    for (let step = 1; step <= 2; step++) {
      await new Promise<void>(resolve => setTimeout(resolve, 15000));
      signal.throwIfAborted();
      if (modelRequests) await complete('只回答 OK。', 'ocLadder 后台诊断步骤 ' + step, signal);
      signal.throwIfAborted();
      probe.value = '已完成 ' + step + '/2 步 · ' + new Date().toLocaleTimeString();
      await ForegroundService.updateForegroundService({ ...notification, body: probe.value });
    }
    await new Promise<void>(resolve => setTimeout(resolve, 8000));
  } catch (error) {
    if (!signal.aborted) probe.value = String(error);
  } finally {
    probing.value = false;
    active = undefined;
    await ForegroundService.stopForegroundService();
  }
}
