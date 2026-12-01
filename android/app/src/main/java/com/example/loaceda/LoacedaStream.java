// Android 流式 HTTP 桥接：把响应分块交给 TypeScript 解析。
package com.example.loaceda;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "LoacedaStream")
public class LoacedaStream extends Plugin {
    private static final Pattern CONTEXT_LIMIT = Pattern.compile("context_length_exceeded|prompt_too_long|maximum context length|context (window|length).{0,30}(exceed|limit|too long)|too many input tokens|上下文.{0,16}(超出|超过|过长)", Pattern.CASE_INSENSITIVE);
    // 网络读取放在工作线程，按请求 ID 保存连接以支持取消。
    private final java.util.concurrent.ExecutorService workers = Executors.newFixedThreadPool(4);
    private final ConcurrentHashMap<String, HttpURLConnection> connections = new ConcurrentHashMap<>();

    @PluginMethod
    public void start(PluginCall call) {
        String id = call.getString("id");
        String address = call.getString("url");
        String body = call.getString("body");
        if (id == null || address == null || body == null) {
            call.reject("Invalid stream request");
            return;
        }
        try {
            URI uri = URI.create(address);
            if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null) {
                call.reject("Streaming requires HTTPS");
                return;
            }
            HttpURLConnection http = (HttpURLConnection) uri.toURL().openConnection();
            if (connections.putIfAbsent(id, http) != null) {
                http.disconnect();
                call.reject("Duplicate stream");
                return;
            }
            workers.execute(() -> read(call, id, http, body));
        } catch (Exception error) {
            call.reject("Invalid stream endpoint");
        }
    }

    private void read(PluginCall call, String id, HttpURLConnection http, String body) {
        try {
            if (!connections.containsKey(id)) { call.reject("Cancelled"); return; }
            // 禁止重定向，避免携带授权信息向另一地址发起请求。
            http.setInstanceFollowRedirects(false);
            http.setConnectTimeout(20000);
            http.setReadTimeout(90000);
            http.setRequestMethod("POST");
            http.setDoOutput(true);
            http.setRequestProperty("Content-Type", "application/json");
            http.setRequestProperty("Accept", "text/event-stream");
            String key = call.getString("key", "");
            if (!key.isEmpty()) http.setRequestProperty("Authorization", "Bearer " + key);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            http.setFixedLengthStreamingMode(bytes.length);
            try (var output = http.getOutputStream()) { output.write(bytes); }
            int status = http.getResponseCode();
            if (status < 200 || status >= 300) {
                String code = null;
                if (status == 400 || status == 413 || status == 422) {
                    try (var errorStream = http.getErrorStream()) {
                        if (errorStream != null) {
                            byte[] buffer = new byte[8192];
                            int length = 0;
                            while (length < buffer.length) {
                                int count = errorStream.read(buffer, length, buffer.length - length);
                                if (count <= 0) break;
                                length += count;
                            }
                            if (CONTEXT_LIMIT.matcher(new String(buffer, 0, length, StandardCharsets.UTF_8)).find()) code = "CONTEXT_LENGTH_EXCEEDED";
                        }
                    } catch (java.io.IOException ignored) { }
                }
                call.reject("HTTP " + status, code);
                return;
            }
            // 按 UTF-8 解码并持续发出文本块，SSE 事件边界由 TypeScript 处理。
            try (var reader = new InputStreamReader(http.getInputStream(), StandardCharsets.UTF_8)) {
                char[] buffer = new char[1024];
                int count;
                while (connections.containsKey(id) && (count = reader.read(buffer)) != -1) {
                    JSObject event = new JSObject();
                    event.put("id", id);
                    event.put("text", new String(buffer, 0, count));
                    notifyListeners("chunk", event);
                }
            }
            call.resolve();
        } catch (Exception error) {
            call.reject("无法读取模型流，请检查网络连接");
        } finally {
            connections.remove(id, http);
            http.disconnect();
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        String id = call.getString("id");
        // 先移除登记，阻止继续发送文本，再异步断开连接。
        HttpURLConnection http = id == null ? null : connections.remove(id);
        if (http != null) java.util.concurrent.CompletableFuture.runAsync(http::disconnect);
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        for (HttpURLConnection http : connections.values()) http.disconnect();
        connections.clear();
        workers.shutdownNow();
        super.handleOnDestroy();
    }
}
