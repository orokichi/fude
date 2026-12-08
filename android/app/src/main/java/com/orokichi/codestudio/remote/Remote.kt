package com.orokichi.codestudio.remote

import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Base64
import com.orokichi.codestudio.CodeStudioApp
import com.orokichi.codestudio.agent.Agent
import com.orokichi.codestudio.agent.Run
import com.orokichi.codestudio.agent.Step
import com.orokichi.codestudio.ai.Gemma
import com.orokichi.codestudio.ai.Http
import com.orokichi.codestudio.ai.Router
import com.orokichi.codestudio.data.Prefs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Chromebook ⇄ phone bridge.
 * Both sides derive a relay topic and an AES-256-GCM key from the pairing code shown on the phone,
 * and exchange end-to-end encrypted messages through an ntfy relay (ntfy.sh by default).
 * The Chromebook asks "AIエージェントでスマートフォンを使用していいですか？"; once allowed there,
 * the phone starts the task by itself (no prompt on the phone), but only while it is unlocked.
 */
object Remote {
    const val RELAY = "https://ntfy.sh"
    private const val ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    val state = MutableStateFlow("未接続") // human-readable connection state
    val lastPc = MutableStateFlow(0L)
    val log = MutableStateFlow<List<String>>(emptyList())
    private var job: Job? = null
    private val seen = ArrayDeque<String>()
    private var lastStepSent = 0L

    // ---------- pairing ----------
    val paired get() = Prefs.remoteKey.isNotBlank()
    fun code(): String = Prefs.str("remoteCode")

    fun newPairing() {
        val r = SecureRandom()
        val raw = (1..16).map { ABC[r.nextInt(ABC.length)] }.joinToString("")
        val code = raw.chunked(4).joinToString("-")
        Prefs.put("remoteCode", code)
        Prefs.remoteTopic = topicOf(raw); Prefs.remoteKey = b64(keyOf(raw)); Prefs.remoteSince = ""
        restart()
    }

    fun unpair() { Prefs.put("remoteCode", null); Prefs.remoteTopic = ""; Prefs.remoteKey = ""; job?.cancel(); state.value = "未接続"; stopService() }

    private fun sha(s: String) = MessageDigest.getInstance("SHA-256").digest(s.toByteArray())
    fun topicOf(raw: String) = "cs-" + sha("codestudio-topic:$raw").take(12).joinToString("") { "%02x".format(it) }
    fun keyOf(raw: String) = sha("codestudio-key:$raw")
    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.NO_WRAP)
    private fun unb64(s: String) = Base64.decode(s, Base64.DEFAULT)

    fun encrypt(json: JSONObject): String {
        val iv = ByteArray(12).also { SecureRandom().nextBytes(it) }
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, SecretKeySpec(unb64(Prefs.remoteKey), "AES"), GCMParameterSpec(128, iv))
        return b64(iv) + "." + b64(c.doFinal(json.toString().toByteArray()))
    }

    fun decrypt(s: String): JSONObject? = runCatching {
        val (iv, ct) = s.trim().split('.', limit = 2)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, SecretKeySpec(unb64(Prefs.remoteKey), "AES"), GCMParameterSpec(128, unb64(iv)))
        JSONObject(String(c.doFinal(unb64(ct))))
    }.getOrNull()

    // ---------- service lifecycle ----------
    fun ensureRunning(c: Context) {
        if (!paired || !Prefs.remoteOn) return
        runCatching { c.startForegroundService(Intent(c, RemoteService::class.java)) }
    }
    private fun stopService() { CodeStudioApp.app.stopService(Intent(CodeStudioApp.app, RemoteService::class.java)) }
    fun restart() { job?.cancel(); job = null; if (paired && Prefs.remoteOn) ensureRunning(CodeStudioApp.app) else stopService() }

    /** Called by RemoteService. Keeps one streaming subscription alive with backoff. */
    fun listen() {
        if (job?.isActive == true) return
        Agent.listener = ::onAgent
        job = CodeStudioApp.scope.launch(Dispatchers.IO) {
            var backoff = 2000L
            while (isActive && paired) {
                try {
                    val since = Prefs.remoteSince.ifBlank { "5m" }
                    val client = Http.client.newBuilder().readTimeout(0, TimeUnit.MILLISECONDS).build()
                    val req = Request.Builder().url("$RELAY/${Prefs.remoteTopic}/json?since=$since").build()
                    client.newCall(req).execute().use { r ->
                        if (!r.isSuccessful) throw IllegalStateException("HTTP ${r.code}")
                        state.value = "待機中（Chromebook からの依頼を受け付けます）"; backoff = 2000L
                        send(status())
                        val src = r.body!!.source()
                        while (isActive) {
                            val line = src.readUtf8Line() ?: break
                            val ev = runCatching { JSONObject(line) }.getOrNull() ?: continue
                            if (ev.optString("event") != "message") continue
                            Prefs.remoteSince = ev.optString("id")
                            val m = decrypt(ev.optString("message")) ?: continue
                            if (m.optString("from") != "pc") continue
                            handle(m)
                        }
                    }
                } catch (t: Throwable) {
                    if (!isActive) break
                    state.value = "再接続中…（${t.message?.take(40)}）"
                }
                delay(backoff); backoff = (backoff * 2).coerceAtMost(60_000)
            }
        }
    }

    private fun note(s: String) { log.value = (listOf(s) + log.value).take(40) }

    private suspend fun handle(m: JSONObject) {
        val id = m.optString("id")
        if (id.isNotBlank()) { if (id in seen) return; seen.addLast(id); if (seen.size > 100) seen.removeFirst() }
        lastPc.value = System.currentTimeMillis()
        m.optString("pc").takeIf { it.isNotBlank() }?.let { if (Prefs.remotePc != it) Prefs.remotePc = it }
        when (m.optString("t")) {
            "hello" -> send(status())
            "stop" -> { Agent.stop(); note("Chromebook から停止") }
            "task" -> {
                val fresh = System.currentTimeMillis() - m.optLong("ts") < 10 * 60_000
                val task = m.optString("task")
                when {
                    !fresh -> note("古い依頼を無視: ${task.take(30)}")
                    !m.optBoolean("approved") -> send(JSONObject().put("t", "rejected").put("id", id).put("reason", "Chromebook 側で許可されていません"))
                    !Prefs.remoteAutoRun -> send(JSONObject().put("t", "rejected").put("id", id).put("reason", "スマホ側でリモート実行がオフです"))
                    Agent.busy -> send(JSONObject().put("t", "rejected").put("id", id).put("reason", "スマホで別のタスクを実行中です"))
                    else -> {
                        note("Chromebook の依頼を実行: ${task.take(40)}")
                        // Approved on the Chromebook: start right away. Agent itself waits for unlock if the phone is locked.
                        Agent.start(task, "pc", id)
                        send(JSONObject().put("t", "ack").put("id", id).put("locked", locked()))
                    }
                }
            }
        }
    }

    private fun locked() = CodeStudioApp.app.getSystemService(KeyguardManager::class.java).isKeyguardLocked

    fun status(): JSONObject = JSONObject().put("t", "status").put("device", "${Build.MANUFACTURER} ${Build.MODEL}")
        .put("a11y", Agent.a11yEnabled(CodeStudioApp.app)).put("locked", locked()).put("busy", Agent.busy)
        .put("autoRun", Prefs.remoteAutoRun).put("gemma", Gemma.downloaded()).put("online", Router.online())
        .put("models", Router.all.filter { it.available() }.joinToString(", ") { it.label })

    private fun onAgent(r: Run, s: Step?) {
        if (r.source != "pc" || !paired) return
        CodeStudioApp.scope.launch(Dispatchers.IO) {
            if (s != null) {
                // throttle to stay well inside the relay's limits
                val wait = 1500 - (System.currentTimeMillis() - lastStepSent); if (wait > 0) delay(wait)
                lastStepSent = System.currentTimeMillis()
                send(JSONObject().put("t", "step").put("id", r.id).put("n", s.n).put("action", s.action).put("args", s.args.take(300)).put("thought", s.thought.take(300)).put("result", s.result.take(400)).put("model", s.model))
            } else if (r.status !in setOf("running")) {
                send(JSONObject().put("t", if (r.status == "waiting_unlock") "waiting" else "done").put("id", r.id).put("status", r.status)
                    .put("summary", r.summary.take(1800)).put("plan", r.plan.joinToString("\n").take(800)).put("steps", r.steps.size))
            } else if (r.steps.isEmpty() && r.plan.isNotEmpty()) {
                send(JSONObject().put("t", "plan").put("id", r.id).put("plan", r.plan.joinToString("\n").take(1500)))
            }
        }
    }

    suspend fun send(m: JSONObject) = withContext(Dispatchers.IO) {
        if (!paired) return@withContext
        m.put("from", "phone").put("ts", System.currentTimeMillis())
        runCatching {
            Http.client.newCall(Request.Builder().url("$RELAY/${Prefs.remoteTopic}").post(encrypt(m).toRequestBody("text/plain".toMediaType())).build()).execute().close()
        }
    }
}
