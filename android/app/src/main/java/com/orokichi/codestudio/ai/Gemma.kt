package com.orokichi.codestudio.ai

import android.app.DownloadManager
import android.content.Context
import android.net.Uri
import com.google.ai.edge.litertlm.Backend
import com.google.ai.edge.litertlm.Contents
import com.google.ai.edge.litertlm.ConversationConfig
import com.google.ai.edge.litertlm.Engine
import com.google.ai.edge.litertlm.EngineConfig
import com.google.ai.edge.litertlm.SamplerConfig
import com.orokichi.codestudio.CodeStudioApp
import com.orokichi.codestudio.data.Prefs
import kotlinx.coroutines.Job
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.util.concurrent.Executors

/** On-device Gemma 4 E2B through LiteRT-LM. Loaded on demand, unloaded after a few idle minutes to save memory and battery. */
object Gemma : Provider {
    const val FILE = "gemma-4-E2B-it.litertlm"
    const val SIZE = 2_588_147_712L
    const val URL = "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/main/$FILE"
    override val id = "local"
    override val label = "Gemma 4 E2B（端末内）"
    override val cloud = false

    private val ctx get() = CodeStudioApp.app
    private val thread = Executors.newSingleThreadExecutor().asCoroutineDispatcher()
    private var engine: Engine? = null
    private var idle: Job? = null
    val backend = MutableStateFlow("")
    val progress = MutableStateFlow(-1f) // -1 = not downloading

    fun file(c: Context = ctx) = File(c.getExternalFilesDir(null), FILE)
    fun downloaded() = file().let { it.exists() && it.length() == SIZE }
    override fun available() = Prefs.useGemma && downloaded()

    fun download(c: Context) {
        if (downloaded() || Prefs.gemmaDownloadId >= 0) return
        file(c).delete()
        val req = DownloadManager.Request(Uri.parse(URL))
            .setTitle("Gemma 4 E2B").setDescription("Code Studio のオフライン AI（約 2.6 GB）")
            .setDestinationInExternalFilesDir(c, null, FILE)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
            .setAllowedOverMetered(true)
        Prefs.gemmaDownloadId = c.getSystemService(DownloadManager::class.java).enqueue(req)
        watch(c)
    }

    /** Polls DownloadManager and publishes progress. Safe to call repeatedly (e.g. on app start). */
    fun watch(c: Context) {
        val id = Prefs.gemmaDownloadId
        if (id < 0) return
        CodeStudioApp.scope.launch {
            val dm = c.getSystemService(DownloadManager::class.java)
            while (true) {
                val cur = dm.query(DownloadManager.Query().setFilterById(id))
                if (cur == null || !cur.moveToFirst()) { cur?.close(); Prefs.gemmaDownloadId = -1; progress.value = -1f; break }
                val st = cur.getInt(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
                val done = cur.getLong(cur.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR))
                cur.close()
                if (st == DownloadManager.STATUS_SUCCESSFUL || st == DownloadManager.STATUS_FAILED) { Prefs.gemmaDownloadId = -1; progress.value = -1f; break }
                progress.value = done.toFloat() / SIZE
                delay(1000)
            }
        }
    }

    fun cancelDownload(c: Context) {
        val id = Prefs.gemmaDownloadId
        if (id >= 0) c.getSystemService(DownloadManager::class.java).remove(id)
        Prefs.gemmaDownloadId = -1; progress.value = -1f
    }

    suspend fun delete() = withContext(thread) {
        unloadNow(); file().delete(); Prefs.put("gemmaDeleted", System.currentTimeMillis())
    }

    private fun unloadNow() { runCatching { engine?.close() }; engine = null; backend.value = "" }

    private fun load(): Engine {
        engine?.let { return it }
        val path = file().absolutePath
        val tries = listOf<Pair<String, () -> Backend>>("GPU" to { Backend.GPU() }, "CPU" to { Backend.CPU() })
        var last: Throwable? = null
        for ((name, b) in tries) {
            try {
                val e = Engine(EngineConfig(modelPath = path, backend = b(), cacheDir = ctx.cacheDir.path))
                e.initialize()
                engine = e; backend.value = name
                return e
            } catch (t: Throwable) { last = t }
        }
        throw IllegalStateException("Gemma を読み込めません: ${last?.message}")
    }

    override suspend fun complete(system: String, msgs: List<Msg>, json: Boolean): String = withContext(thread) {
        idle?.cancel()
        val e = load()
        // Gemma runs best with a compact single-turn prompt: flatten the recent history.
        val prompt = buildString {
            msgs.takeLast(8).forEach { append(if (it.role == "assistant") "【あなたの前回の出力】\n" else "【入力】\n").append(it.text.take(6000)).append("\n\n") }
            if (json) append("JSON オブジェクト 1 つだけで答えてください。")
        }
        val out = e.createConversation(
            ConversationConfig(systemInstruction = Contents.of(system), samplerConfig = SamplerConfig(topK = 40, topP = 0.95, temperature = 0.3))
        ).use { it.sendMessage(prompt).toString() }
        idle = CodeStudioApp.scope.launch { delay(180_000); withContext(thread) { unloadNow() } }
        out
    }
}
