package com.orokichi.codestudio.agent

import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Settings
import com.orokichi.codestudio.CodeStudioApp
import com.orokichi.codestudio.ai.Kind
import com.orokichi.codestudio.ai.Msg
import com.orokichi.codestudio.ai.Router
import com.orokichi.codestudio.data.Notes
import com.orokichi.codestudio.data.Prefs
import com.orokichi.codestudio.ui.MainActivity
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.util.Locale

data class Step(val n: Int, val action: String, val args: String, val thought: String, val result: String = "", val model: String = "")
data class Run(
    val id: String, val task: String, val source: String, // "phone" | "pc"
    val status: String = "running", // running | waiting_unlock | done | stopped | error
    val plan: List<String> = emptyList(), val steps: List<Step> = emptyList(),
    val summary: String = "", val noteId: String = "", val started: Long = System.currentTimeMillis(),
)

/** Plan-then-act agent that drives the phone through the accessibility service. */
object Agent {
    val run = MutableStateFlow<Run?>(null)
    val history = MutableStateFlow<List<Run>>(emptyList())
    private var job: Job? = null
    /** Called on every change (used by the Chromebook bridge to stream progress). */
    var listener: ((Run, Step?) -> Unit)? = null

    private val ctx: Context get() = CodeStudioApp.app
    val busy get() = job?.isActive == true

    private val PLAN_SYSTEM = """
あなたは Android スマートフォンを操作する AI エージェントの「計画担当」です。ユーザーの依頼を、画面操作で実行できる 3〜8 個の具体的な手順に分けます。
使えるもの: アプリの起動、URL を開く、タップ、キーボード入力、スクロール、戻る、ホーム、Web 検索・ページ取得、ノートへの記録。
JSON だけを返す: {"plan": ["手順1", "手順2", ...], "app": "最初に開くとよいアプリ名またはURL（なければ空）"}
""".trimIndent()

    private val STEP_SYSTEM = """
あなたは Android スマートフォンを操作する AI エージェントです。毎ターン、今の画面（[番号] 要素 "文字" (x,y) 状態 の一覧）と計画を見て、次の 1 手を JSON 1 つで返します。
形式: {"thought": "状況と次の一手（日本語 1 文）", "action": "<名前>", "args": {...}}
action:
- tap {"node": 番号} または {"x": 数, "y": 数}   … 要素指定を優先
- long_press {"node": 番号}
- type {"text": "...", "node": 番号(省略可), "clear": true/false, "enter": true/false}   … キーボード入力
- key {"key": "enter|delete|tab|space|search"}
- scroll {"direction": "down|up|left|right", "node": 番号(省略可)}
- back {} / home {} / recents {} / notifications {}
- launch {"app": "Chrome などのアプリ名かパッケージ名"}
- open_url {"url": "https://..."}
- wait {"ms": 1000〜5000}
- web_search {"query": "..."}   … 画面を使わずに調べる
- fetch_page {"url": "..."}
- note {"text": "記録したい内容（読み取った情報など）"}
- finish {"summary": "結果の要約（日本語、Markdown 可）", "success": true/false}
ルール:
- 画面に出ている番号だけを使う。操作後の画面は次のターンで届く。
- 権限の許可ダイアログ・確認ダイアログは、タスクに必要なら自分で許可して進める。
- タスクに明記されていない購入・送金・送信・削除・パスワード入力はしないで finish で確認を求める。
- 同じ操作が 3 回効かなければ別の方法（戻る・スクロール・URL を直接開く等）に切り替える。
- 読み取った重要な情報は note に残す。完了したら finish。
""".trimIndent()

    fun start(task: String, source: String = "phone", id: String = System.currentTimeMillis().toString(36)): Boolean {
        if (busy) return false
        val noteId = Notes.create("操作ログ: ${task.take(30)}", "# 操作ログ\n\nタスク: $task\n依頼元: ${if (source == "pc") "Chromebook" else "スマートフォン"}\n\n", "agent")
        run.value = Run(id, task, source, noteId = noteId)
        emit(null)
        job = CodeStudioApp.scope.launch { loop() }
        return true
    }

    fun stop() { job?.cancel() }

    private fun emit(s: Step?) { run.value?.let { r -> listener?.invoke(r, s) } }
    private fun set(f: (Run) -> Run) { run.update { it?.let(f) }; emit(null) }
    private fun log(line: String) { run.value?.noteId?.let { Notes.append(it, line) } }

    private fun locked() = ctx.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    private suspend fun loop() {
        val r0 = run.value ?: return
        AgentService.start(ctx, r0.task)
        var status = "done"; var summary = ""
        try {
            // Only operate while unlocked: wait for the user to unlock instead of failing.
            if (locked()) { set { it.copy(status = "waiting_unlock") }; log("ロック解除待ち"); while (locked()) delay(1500); set { it.copy(status = "running") }; log("ロック解除を確認") }
            val svc0 = AgentAccessibilityService.instance
            if (svc0 == null) throw IllegalStateException("ユーザー補助の「Code Studio エージェント」が無効です。設定でオンにしてください")

            // 1) plan with the strong model
            val (planOut, planModel) = Router.complete(Kind.PLAN, PLAN_SYSTEM, listOf(Msg("user", "依頼: ${r0.task}\nインストール済みの主なアプリ: ${apps().take(60).joinToString(", ")}")))
            val pj = parse(planOut)
            val plan = pj.optJSONArray("plan")?.let { a -> (0 until a.length()).map { a.getString(it) } } ?: listOf(r0.task)
            set { it.copy(plan = plan) }
            log("計画（$planModel）:\n" + plan.mapIndexed { i, s -> "  ${i + 1}. $s" }.joinToString("\n"))
            pj.optString("app").takeIf { it.isNotBlank() }?.let { first ->
                val res = if (first.startsWith("http")) openUrl(first) else launch(first)
                addStep(Step(0, if (first.startsWith("http")) "open_url" else "launch", first, "最初のアプリを開く", res, planModel))
                delay(1500)
            }

            // 2) act with the fast model, one action per turn
            val hist = ArrayList<Msg>()
            val max = Prefs.maxSteps
            var n = 1
            while (n <= max) {
                if (locked()) { set { it.copy(status = "waiting_unlock") }; while (locked()) delay(1500); set { it.copy(status = "running") } }
                val svc = AgentAccessibilityService.instance ?: throw IllegalStateException("ユーザー補助が切れました")
                val screen = svc.screen()
                val ctxMsg = "依頼: ${r0.task}\n計画:\n${plan.mapIndexed { i, s -> "${i + 1}. $s" }.joinToString("\n")}\n\n今の画面:\n${screen.take(9000)}"
                val msgs = hist.takeLast(12) + Msg("user", ctxMsg)
                val (out, model) = Router.complete(Kind.STEP, STEP_SYSTEM, msgs)
                val j = try { parse(out) } catch (e: Exception) { null }
                if (j == null) { hist += Msg("assistant", out.take(500)); hist += Msg("user", "JSON オブジェクト 1 つだけで返してください"); n++; continue }
                val action = j.optString("action"); val args = j.optJSONObject("args") ?: JSONObject(); val thought = j.optString("thought")
                if (action == "finish") {
                    summary = args.optString("summary", thought)
                    addStep(Step(n, action, "", thought, summary, model)); break
                }
                val res = act(svc, action, args)
                addStep(Step(n, action, args.toString(), thought, res, model))
                hist += Msg("assistant", JSONObject().put("thought", thought).put("action", action).put("args", args).toString())
                hist += Msg("user", "結果: $res")
                delay(if (action in setOf("launch", "open_url")) 1800 else 700)
                n++
            }
            if (n > max) summary = "最大 $max ステップに達したので止めました。"
        } catch (e: CancellationException) { status = "stopped"; summary = "停止しました" }
        catch (e: Throwable) { status = "error"; summary = e.message ?: e.toString() }
        set { it.copy(status = status, summary = summary) }
        log("終了（${statusJa(status)}）: ${summary.lineSequence().firstOrNull().orEmpty()}")
        run.value?.let { r -> Notes.get(r.noteId)?.let { Notes.update(it.id, it.title, it.body + "\n## 結果\n$summary\n") }; history.update { (listOf(r) + it).take(30) } }
        AgentService.stop(ctx)
        ctx.getSystemService(NotificationManager::class.java).notify(12, AgentService.notification(ctx, if (status == "done") "エージェントが完了しました" else "エージェント: ${statusJa(status)}", summary.take(300), channel = CodeStudioApp.CH_DONE))
        emit(null)
    }

    fun statusJa(s: String) = when (s) { "running" -> "実行中"; "waiting_unlock" -> "ロック解除待ち"; "done" -> "完了"; "stopped" -> "停止"; else -> "エラー" }

    private fun addStep(s: Step) {
        set { it.copy(steps = it.steps + s) }
        log("${s.action} ${s.args.take(120)} → ${s.result.take(160)}")
        emit(s)
    }

    private suspend fun act(svc: AgentAccessibilityService, a: String, args: JSONObject): String {
        val node = if (args.has("node")) args.optInt("node") else null
        return when (a) {
            "tap" -> if (node != null) (if (svc.tapNode(node)) "[$node] をタップ" else "[$node] が見つかりません") else if (svc.tap(args.optInt("x"), args.optInt("y"))) "(${args.optInt("x")},${args.optInt("y")}) をタップ" else "タップ失敗"
            "long_press" -> if (node != null && svc.tapNode(node, long = true)) "[$node] を長押し" else "長押し失敗"
            "type" -> svc.type(node, args.optString("text"), args.optBoolean("enter"), args.optBoolean("clear"))
            "key" -> if (svc.key(args.optString("key").lowercase(Locale.ROOT))) "${args.optString("key")} を押しました" else "キーを送れませんでした（入力欄が未選択の可能性）"
            "scroll" -> if (svc.scroll(args.optString("direction", "down"), node)) "${args.optString("direction", "down")} にスクロール" else "スクロール失敗"
            "back" -> ok(svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK), "戻る")
            "home" -> ok(svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME), "ホーム")
            "recents" -> ok(svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS), "最近のアプリ")
            "notifications" -> ok(svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS), "通知")
            "launch" -> launch(args.optString("app"))
            "open_url" -> openUrl(args.optString("url"))
            "wait" -> { delay(args.optLong("ms", 1500).coerceIn(300, 8000)); "待機しました" }
            "web_search" -> Web.search(args.optString("query")).take(5000)
            "fetch_page" -> Web.fetch(args.optString("url")).take(7000)
            "note" -> { log("📝 " + args.optString("text")); "ノートに記録しました" }
            else -> "不明な action: $a"
        }
    }

    private fun ok(b: Boolean, label: String) = if (b) label else "$label に失敗"

    fun apps(): List<String> {
        val pm = ctx.packageManager
        return pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0).map { it.loadLabel(pm).toString() }.distinct().sorted()
    }

    fun launch(name: String): String {
        if (name.isBlank()) return "アプリ名が必要です"
        val pm = ctx.packageManager
        var intent = if (name.contains('.')) pm.getLaunchIntentForPackage(name) else null
        var label = name
        if (intent == null) {
            val want = name.lowercase(Locale.ROOT).trim()
            val list = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), PackageManager.MATCH_ALL)
            val best = list.firstOrNull { it.loadLabel(pm).toString().lowercase(Locale.ROOT) == want }
                ?: list.firstOrNull { it.loadLabel(pm).toString().lowercase(Locale.ROOT).contains(want) || it.activityInfo.packageName.lowercase(Locale.ROOT).contains(want) }
                ?: return "「$name」が見つかりません"
            intent = pm.getLaunchIntentForPackage(best.activityInfo.packageName); label = best.loadLabel(pm).toString()
        }
        intent ?: return "起動できません"
        val c: Context = AgentAccessibilityService.instance ?: ctx // a11y services may start activities from the background
        c.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return "$label を起動"
    }

    fun openUrl(url: String): String = runCatching {
        val c: Context = AgentAccessibilityService.instance ?: ctx
        c.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); "$url を開きました"
    }.getOrElse { "開けません: ${it.message}" }

    fun returnToApp() {
        val c: Context = AgentAccessibilityService.instance ?: ctx
        c.startActivity(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
    }

    fun parse(t: String): JSONObject {
        val s = t.indexOf('{'); val e = t.lastIndexOf('}')
        if (s < 0 || e <= s) throw IllegalArgumentException("JSON がありません")
        return JSONObject(t.substring(s, e + 1))
    }

    fun a11yEnabled(c: Context): Boolean {
        if (AgentAccessibilityService.instance != null) return true
        val list = Settings.Secure.getString(c.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: return false
        return list.contains("${c.packageName}/") && list.contains("AgentAccessibilityService")
    }
}
