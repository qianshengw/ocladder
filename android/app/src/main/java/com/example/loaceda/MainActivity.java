// Android 入口：启动 Capacitor WebView 前注册流式网络插件。
package com.example.loaceda;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LoacedaStream.class);
        super.onCreate(savedInstanceState);
    }
}
