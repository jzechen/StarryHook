package com.starryhook.game;

import android.os.Bundle;

import androidx.core.splashscreen.SplashScreen;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 兑现 Theme.SplashScreen 的 postSplashScreenTheme 切换(2026-12-11 补):
        // 不经 installSplashScreen,Activity 整个生命周期停留在启动主题,
        // AppTheme.NoActionBar 的窗口底色/系统栏色永不生效。须在 super.onCreate
        // 之前调用(splashscreen 库契约)。
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
    }
}
