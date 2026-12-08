package com.orokichi.codestudio;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.graphics.Path;
import android.graphics.Rect;
import android.os.Build;
import android.os.Bundle;
import android.util.DisplayMetrics;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Reads the current screen as a list of UI elements and performs taps, typing, scrolls and global actions for the AI agent. */
public class AgentAccessibilityService extends AccessibilityService {
    static volatile AgentAccessibilityService instance;
    private final List<AccessibilityNodeInfo> nodes = new ArrayList<>();
    private volatile String lastPackage = "";

    @Override protected void onServiceConnected() { super.onServiceConnected(); instance = this; }
    @Override public boolean onUnbind(android.content.Intent i) { instance = null; return super.onUnbind(i); }
    @Override public void onDestroy() { instance = null; super.onDestroy(); }
    @Override public void onInterrupt() {}
    @Override public void onAccessibilityEvent(AccessibilityEvent e) {
        if (e != null && e.getEventType() == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED && e.getPackageName() != null) lastPackage = e.getPackageName().toString();
    }

    // ---------- screen ----------
    synchronized String[] screen() {
        nodes.clear();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            for (AccessibilityWindowInfo w : getWindows()) { if (w.getType() == AccessibilityWindowInfo.TYPE_APPLICATION && w.getRoot() != null) { root = w.getRoot(); break; } }
        }
        if (root == null) return new String[]{"", "画面を取得できませんでした（ロック中や保護された画面の可能性）"};
        String pkg = root.getPackageName() == null ? lastPackage : root.getPackageName().toString();
        StringBuilder sb = new StringBuilder();
        DisplayMetrics dm = getResources().getDisplayMetrics();
        sb.append("アプリ: ").append(pkg).append("  画面: ").append(dm.widthPixels).append("x").append(dm.heightPixels).append('\n');
        walk(root, sb, 0);
        if (nodes.isEmpty()) sb.append("(操作できる要素が見つかりません)");
        return new String[]{pkg, sb.toString()};
    }

    private void walk(AccessibilityNodeInfo n, StringBuilder sb, int depth) {
        if (n == null || nodes.size() >= 220 || depth > 40) return;
        if (!n.isVisibleToUser()) return;
        CharSequence t = n.getText(), d = n.getContentDescription(), hint = Build.VERSION.SDK_INT >= 26 ? n.getHintText() : null;
        boolean click = n.isClickable() || n.isLongClickable(), edit = n.isEditable(), scroll = n.isScrollable(), check = n.isCheckable();
        String label = t != null && t.length() > 0 ? t.toString() : d != null && d.length() > 0 ? d.toString() : hint != null ? hint.toString() : "";
        if (click || edit || scroll || check || label.length() > 0) {
            Rect r = new Rect(); n.getBoundsInScreen(r);
            if (r.width() > 0 && r.height() > 0) {
                int idx = nodes.size(); nodes.add(n);
                String cls = n.getClassName() == null ? "View" : n.getClassName().toString();
                cls = cls.substring(cls.lastIndexOf('.') + 1);
                label = label.replace('\n', ' ');
                if (label.length() > 80) label = label.substring(0, 80) + "…";
                sb.append('[').append(idx).append("] ").append(cls);
                if (label.length() > 0) sb.append(" \"").append(label).append('"');
                sb.append(" (").append(r.centerX()).append(',').append(r.centerY()).append(')');
                if (click) sb.append(" タップ可");
                if (edit) sb.append(" 入力欄");
                if (scroll) sb.append(" スクロール可");
                if (check) sb.append(n.isChecked() ? " ☑" : " ☐");
                if (n.isFocused()) sb.append(" フォーカス中");
                String id = n.getViewIdResourceName();
                if (id != null) sb.append(" id=").append(id.substring(id.indexOf('/') + 1));
                sb.append('\n');
            }
        }
        for (int i = 0; i < n.getChildCount(); i++) walk(n.getChild(i), sb, depth + 1);
    }

    synchronized AccessibilityNodeInfo node(int i) { return i >= 0 && i < nodes.size() ? nodes.get(i) : null; }

    // ---------- actions ----------
    boolean gesture(Path p, long ms) {
        GestureDescription g = new GestureDescription.Builder().addStroke(new GestureDescription.StrokeDescription(p, 0, ms)).build();
        final CountDownLatch latch = new CountDownLatch(1);
        final boolean[] ok = {false};
        boolean sent = dispatchGesture(g, new GestureResultCallback() {
            @Override public void onCompleted(GestureDescription d) { ok[0] = true; latch.countDown(); }
            @Override public void onCancelled(GestureDescription d) { latch.countDown(); }
        }, null);
        if (!sent) return false;
        try { latch.await(ms + 3000, TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {}
        return ok[0];
    }

    boolean tap(int x, int y) { Path p = new Path(); p.moveTo(x, y); p.lineTo(x + 1, y + 1); return gesture(p, 60); }

    boolean tapNode(int i) {
        AccessibilityNodeInfo n = node(i);
        if (n == null) return false;
        AccessibilityNodeInfo c = n;
        for (int k = 0; c != null && k < 6; k++, c = c.getParent()) if (c.isClickable() && c.performAction(AccessibilityNodeInfo.ACTION_CLICK)) return true;
        Rect r = new Rect(); n.getBoundsInScreen(r);
        return tap(r.centerX(), r.centerY());
    }

    boolean type(int i, String text, boolean enter) {
        AccessibilityNodeInfo n = i >= 0 ? node(i) : null;
        if (n != null && !n.isEditable()) { tapNode(i); sleep(400); n = null; }
        if (n == null) { AccessibilityNodeInfo root = getRootInActiveWindow(); if (root != null) n = root.findFocus(AccessibilityNodeInfo.FOCUS_INPUT); }
        if (n == null) return false;
        n.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
        Bundle b = new Bundle();
        b.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
        boolean ok = n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b);
        if (enter && Build.VERSION.SDK_INT >= 30) { sleep(200); n.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId()); }
        return ok;
    }

    boolean scroll(String dir, int i) {
        AccessibilityNodeInfo n = node(i);
        boolean fwd = "down".equals(dir) || "right".equals(dir);
        for (AccessibilityNodeInfo c = n; c != null; c = c.getParent())
            if (c.isScrollable()) return c.performAction(fwd ? AccessibilityNodeInfo.ACTION_SCROLL_FORWARD : AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD);
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int w = dm.widthPixels, h = dm.heightPixels;
        Path p = new Path();
        switch (dir) {
            case "up": p.moveTo(w / 2f, h * 0.3f); p.lineTo(w / 2f, h * 0.75f); break;
            case "left": p.moveTo(w * 0.2f, h / 2f); p.lineTo(w * 0.8f, h / 2f); break;
            case "right": p.moveTo(w * 0.8f, h / 2f); p.lineTo(w * 0.2f, h / 2f); break;
            default: p.moveTo(w / 2f, h * 0.75f); p.lineTo(w / 2f, h * 0.3f);
        }
        return gesture(p, 350);
    }

    static void sleep(long ms) { try { Thread.sleep(ms); } catch (InterruptedException ignored) {} }
}
