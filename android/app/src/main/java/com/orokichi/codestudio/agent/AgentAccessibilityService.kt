package com.orokichi.codestudio.agent

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Path
import android.graphics.Rect
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityWindowInfo
import android.view.inputmethod.EditorInfo
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/** Reads the screen as a numbered list of elements and performs taps, keyboard input, scrolls and global actions for the agent. */
class AgentAccessibilityService : AccessibilityService() {
    private val nodes = ArrayList<AccessibilityNodeInfo>()
    @Volatile var lastPackage = ""

    override fun onServiceConnected() { super.onServiceConnected(); instance = this; connected.value = true }
    override fun onUnbind(intent: Intent?): Boolean { instance = null; connected.value = false; return super.onUnbind(intent) }
    override fun onDestroy() { instance = null; connected.value = false; super.onDestroy() }
    override fun onInterrupt() {}
    override fun onAccessibilityEvent(e: AccessibilityEvent?) {
        if (e?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) e.packageName?.let { lastPackage = it.toString() }
    }

    // ---------------- screen ----------------
    @Synchronized fun screen(): String {
        nodes.clear()
        var root = rootInActiveWindow
        if (root == null) root = windows.firstOrNull { it.type == AccessibilityWindowInfo.TYPE_APPLICATION && it.root != null }?.root
        if (root == null) return "画面を取得できませんでした（ロック中・保護された画面の可能性）"
        val dm = resources.displayMetrics
        val sb = StringBuilder()
        sb.append("アプリ: ").append(root.packageName ?: lastPackage).append("  画面: ").append(dm.widthPixels).append('x').append(dm.heightPixels).append('\n')
        // IME / system dialogs (permission prompts) live in other windows; include them first.
        windows.filter { it.type == AccessibilityWindowInfo.TYPE_SYSTEM && it.root != null && it.root.packageName?.contains("permissioncontroller") == true }
            .forEach { w -> sb.append("（システムのダイアログ）\n"); walk(w.root, sb, 0) }
        walk(root, sb, 0)
        if (nodes.isEmpty()) sb.append("(操作できる要素が見つかりません)")
        return sb.toString()
    }

    private fun walk(n: AccessibilityNodeInfo?, sb: StringBuilder, depth: Int) {
        if (n == null || nodes.size >= 220 || depth > 45 || !n.isVisibleToUser) return
        val t = n.text; val d = n.contentDescription; val hint = if (Build.VERSION.SDK_INT >= 26) n.hintText else null
        val click = n.isClickable || n.isLongClickable; val edit = n.isEditable; val scroll = n.isScrollable; val check = n.isCheckable
        var label = when { !t.isNullOrEmpty() -> t.toString(); !d.isNullOrEmpty() -> d.toString(); !hint.isNullOrEmpty() -> hint.toString(); else -> "" }
        if (click || edit || scroll || check || label.isNotEmpty()) {
            val r = Rect(); n.getBoundsInScreen(r)
            if (r.width() > 0 && r.height() > 0) {
                val idx = nodes.size; nodes.add(n)
                val cls = (n.className ?: "View").toString().substringAfterLast('.')
                label = label.replace('\n', ' ').let { if (it.length > 80) it.take(80) + "…" else it }
                sb.append('[').append(idx).append("] ").append(cls)
                if (label.isNotEmpty()) sb.append(" \"").append(label).append('"')
                sb.append(" (").append(r.centerX()).append(',').append(r.centerY()).append(')')
                if (click) sb.append(" タップ可")
                if (edit) sb.append(" 入力欄")
                if (scroll) sb.append(" スクロール可")
                if (check) sb.append(if (n.isChecked) " ☑" else " ☐")
                if (n.isFocused) sb.append(" フォーカス中")
                if (!n.isEnabled) sb.append(" 無効")
                n.viewIdResourceName?.let { sb.append(" id=").append(it.substringAfter('/')) }
                sb.append('\n')
            }
        }
        for (i in 0 until n.childCount) walk(n.getChild(i), sb, depth + 1)
    }

    @Synchronized private fun node(i: Int?) = if (i != null && i in nodes.indices) nodes[i] else null

    // ---------------- gestures ----------------
    private suspend fun gesture(p: Path, ms: Long): Boolean = suspendCancellableCoroutine { cont ->
        val g = GestureDescription.Builder().addStroke(GestureDescription.StrokeDescription(p, 0, ms)).build()
        val sent = dispatchGesture(g, object : GestureResultCallback() {
            override fun onCompleted(d: GestureDescription?) { if (cont.isActive) cont.resume(true) }
            override fun onCancelled(d: GestureDescription?) { if (cont.isActive) cont.resume(false) }
        }, null)
        if (!sent && cont.isActive) cont.resume(false)
    }

    suspend fun tap(x: Int, y: Int, long: Boolean = false): Boolean = gesture(Path().apply { moveTo(x.toFloat(), y.toFloat()) }, if (long) 700 else 60)

    suspend fun tapNode(i: Int, long: Boolean = false): Boolean {
        val n = node(i) ?: return false
        var c: AccessibilityNodeInfo? = n
        val act = if (long) AccessibilityNodeInfo.ACTION_LONG_CLICK else AccessibilityNodeInfo.ACTION_CLICK
        repeat(6) {
            val cc = c ?: return@repeat
            if ((if (long) cc.isLongClickable else cc.isClickable) && cc.performAction(act)) return true
            c = cc.parent
        }
        val r = Rect(); n.getBoundsInScreen(r)
        return tap(r.centerX(), r.centerY(), long)
    }

    suspend fun swipe(x1: Int, y1: Int, x2: Int, y2: Int, ms: Long = 350) = gesture(Path().apply { moveTo(x1.toFloat(), y1.toFloat()); lineTo(x2.toFloat(), y2.toFloat()) }, ms)

    suspend fun scroll(dir: String, i: Int?): Boolean {
        val fwd = dir == "down" || dir == "right"
        var c = node(i)
        while (c != null) {
            if (c.isScrollable) return c.performAction(if (fwd) AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)
            c = c.parent
        }
        val w = resources.displayMetrics.widthPixels; val h = resources.displayMetrics.heightPixels
        return when (dir) {
            "up" -> swipe(w / 2, (h * 0.3).toInt(), w / 2, (h * 0.75).toInt())
            "left" -> swipe((w * 0.2).toInt(), h / 2, (w * 0.8).toInt(), h / 2)
            "right" -> swipe((w * 0.8).toInt(), h / 2, (w * 0.2).toInt(), h / 2)
            else -> swipe(w / 2, (h * 0.75).toInt(), w / 2, (h * 0.3).toInt())
        }
    }

    // ---------------- keyboard ----------------
    /**
     * Types like a real keyboard: on Android 13+ the service is also an input method for the focused field
     * (flagInputMethodEditor), so text is committed through the input connection exactly like an IME,
     * and the user's own keyboard keeps working normally. Falls back to ACTION_SET_TEXT.
     */
    suspend fun type(i: Int?, text: String, enter: Boolean, clear: Boolean): String {
        var target = node(i)
        if (target != null && !target.isFocused) { tapNode(i!!); target.performAction(AccessibilityNodeInfo.ACTION_FOCUS); delay(350) }
        if (target == null || !target.isEditable) target = rootInActiveWindow?.findFocus(AccessibilityNodeInfo.FOCUS_INPUT) ?: target
        if (Build.VERSION.SDK_INT >= 33) {
            val ic = inputMethod?.currentInputConnection
            if (ic != null) {
                if (clear) { ic.performContextMenuAction(android.R.id.selectAll); ic.commitText("", 1, null) }
                ic.commitText(text, 1, null)
                if (enter) pressEnter()
                return "キーボードで入力しました"
            }
        }
        val t = target ?: return "入力欄が見つかりません（先に入力欄をタップしてください）"
        val full = if (clear) text else (t.text?.toString().orEmpty() + text)
        val ok = t.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, full) })
        if (enter && Build.VERSION.SDK_INT >= 30) t.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.id)
        return if (ok) "入力しました" else "入力できませんでした"
    }

    fun pressEnter(): Boolean {
        if (Build.VERSION.SDK_INT < 33) return false
        val im = inputMethod ?: return false
        val ic = im.currentInputConnection ?: return false
        val action = (im.currentInputEditorInfo?.imeOptions ?: 0) and EditorInfo.IME_MASK_ACTION
        if (action != EditorInfo.IME_ACTION_NONE && action != EditorInfo.IME_ACTION_UNSPECIFIED) { ic.performEditorAction(action); return true }
        ic.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_ENTER)); ic.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, KeyEvent.KEYCODE_ENTER))
        return true
    }

    fun key(name: String): Boolean {
        if (name == "enter" || name == "search" || name == "go") return pressEnter()
        if (Build.VERSION.SDK_INT < 33) return false
        val ic = inputMethod?.currentInputConnection ?: return false
        val code = when (name) { "delete", "backspace" -> KeyEvent.KEYCODE_DEL; "tab" -> KeyEvent.KEYCODE_TAB; "space" -> KeyEvent.KEYCODE_SPACE; "escape" -> KeyEvent.KEYCODE_ESCAPE; "up" -> KeyEvent.KEYCODE_DPAD_UP; "down" -> KeyEvent.KEYCODE_DPAD_DOWN; "left" -> KeyEvent.KEYCODE_DPAD_LEFT; "right" -> KeyEvent.KEYCODE_DPAD_RIGHT; else -> return false }
        ic.sendKeyEvent(KeyEvent(KeyEvent.ACTION_DOWN, code)); ic.sendKeyEvent(KeyEvent(KeyEvent.ACTION_UP, code))
        return true
    }

    companion object {
        @Volatile var instance: AgentAccessibilityService? = null
        val connected = MutableStateFlow(false)
    }
}
