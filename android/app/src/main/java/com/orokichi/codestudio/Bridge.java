package com.orokichi.codestudio;

import android.app.NotificationManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.text.TextUtils;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;
import java.util.Locale;

/** window.CodeStudioAndroid — every method returns a JSON string {ok, message, ...}. */
public class Bridge {
    private final MainActivity act;
    Bridge(MainActivity a) { act = a; }

    private static String res(boolean ok, String msg) {
        try { return new JSONObject().put("ok", ok).put("message", msg == null ? "" : msg).toString(); } catch (Exception e) { return "{\"ok\":false}"; }
    }
    private AgentAccessibilityService svc() { return AgentAccessibilityService.instance; }
    private String need() { return res(false, "ユーザー補助（Code Studio エージェント）が無効です"); }
    private Context ctx() { AgentAccessibilityService s = svc(); return s != null ? s : act; }

    @JavascriptInterface public String isServiceEnabled() {
        boolean on = svc() != null;
        if (!on) {
            String list = Settings.Secure.getString(act.getContentResolver(), Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES);
            on = list != null && list.contains(new ComponentName(act, AgentAccessibilityService.class).flattenToString()) && svc() != null;
        }
        return res(on, on ? "有効" : "無効");
    }

    @JavascriptInterface public String openAccessibilitySettings() {
        act.startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return res(true, "設定を開きました");
    }

    @JavascriptInterface public String screen() {
        AgentAccessibilityService s = svc(); if (s == null) return need();
        String[] r = s.screen();
        try {
            int count = r[1].split("\n").length - 1;
            return new JSONObject().put("ok", true).put("package", r[0]).put("count", count).put("text", r[1]).toString();
        } catch (Exception e) { return res(false, e.getMessage()); }
    }

    @JavascriptInterface public String tap(int x, int y) { AgentAccessibilityService s = svc(); if (s == null) return need(); return res(s.tap(x, y), "(" + x + "," + y + ") をタップ"); }
    @JavascriptInterface public String tapNode(int i) { AgentAccessibilityService s = svc(); if (s == null) return need(); boolean ok = s.tapNode(i); return res(ok, ok ? "[" + i + "] をタップ" : "要素 [" + i + "] が見つかりません。android_screen で取り直してください"); }
    @JavascriptInterface public String typeText(int i, String text, boolean enter) { AgentAccessibilityService s = svc(); if (s == null) return need(); boolean ok = s.type(i, text, enter); return res(ok, ok ? "入力しました" : "入力欄が見つかりません"); }
    @JavascriptInterface public String scroll(String dir, int i) { AgentAccessibilityService s = svc(); if (s == null) return need(); return res(s.scroll(dir == null ? "down" : dir, i), dir + " にスクロール"); }
    @JavascriptInterface public String back() { AgentAccessibilityService s = svc(); if (s == null) return need(); return res(s.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK), "戻る"); }
    @JavascriptInterface public String home() { AgentAccessibilityService s = svc(); if (s == null) return need(); return res(s.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME), "ホーム"); }

    @JavascriptInterface public String launchApp(String name) {
        if (TextUtils.isEmpty(name)) return res(false, "アプリ名が必要です");
        PackageManager pm = act.getPackageManager();
        Intent launch = name.contains(".") ? pm.getLaunchIntentForPackage(name) : null;
        String label = name;
        if (launch == null) {
            Intent q = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> apps = pm.queryIntentActivities(q, 0);
            String want = name.toLowerCase(Locale.ROOT).trim();
            ResolveInfo best = null;
            for (ResolveInfo ri : apps) {
                String l = ri.loadLabel(pm).toString().toLowerCase(Locale.ROOT);
                if (l.equals(want)) { best = ri; break; }
                if (best == null && (l.contains(want) || ri.activityInfo.packageName.toLowerCase(Locale.ROOT).contains(want))) best = ri;
            }
            if (best == null) return res(false, "「" + name + "」が見つかりません");
            launch = pm.getLaunchIntentForPackage(best.activityInfo.packageName);
            label = best.loadLabel(pm).toString();
        }
        if (launch == null) return res(false, "起動できません");
        ctx().startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        return res(true, label + " を起動");
    }

    @JavascriptInterface public String listApps() {
        PackageManager pm = act.getPackageManager();
        JSONArray a = new JSONArray();
        for (ResolveInfo ri : pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)) a.put(ri.loadLabel(pm) + " (" + ri.activityInfo.packageName + ")");
        try { return new JSONObject().put("ok", true).put("apps", a).toString(); } catch (Exception e) { return res(false, ""); }
    }

    @JavascriptInterface public String openUrl(String url) {
        try { ctx().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); return res(true, url + " を開きました"); }
        catch (Exception e) { return res(false, e.getMessage()); }
    }

    @JavascriptInterface public String returnToApp() {
        ctx().startActivity(new Intent(act, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP));
        return res(true, "Code Studio に戻りました");
    }

    @JavascriptInterface public String keepAlive(boolean on) {
        try {
            Intent i = new Intent(act, AgentRunService.class);
            if (on) { if (Build.VERSION.SDK_INT >= 26) act.startForegroundService(i); else act.startService(i); }
            else act.stopService(i);
            act.keepScreen(on);
            return res(true, on ? "実行中" : "停止");
        } catch (Exception e) { return res(false, e.getMessage()); }
    }

    @JavascriptInterface public String notify(String title, String text) {
        try { act.getSystemService(NotificationManager.class).notify(2, AgentRunService.build(act, title, text)); return res(true, ""); }
        catch (Exception e) { return res(false, e.getMessage()); }
    }
}
