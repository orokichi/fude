package com.orokichi.codestudio.ai

import com.orokichi.codestudio.data.Prefs
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

data class Msg(val role: String, val text: String) // role: user | assistant

class HttpError(val code: Int, msg: String) : Exception(msg)

object Http {
    val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS).readTimeout(120, TimeUnit.SECONDS).writeTimeout(60, TimeUnit.SECONDS).build()
    private val JSON = "application/json".toMediaType()

    fun postJson(url: String, body: JSONObject, headers: Map<String, String>): JSONObject {
        val rb = Request.Builder().url(url).post(body.toString().toRequestBody(JSON))
        headers.forEach { (k, v) -> rb.header(k, v) }
        client.newCall(rb.build()).execute().use { r ->
            val t = r.body?.string().orEmpty()
            if (!r.isSuccessful) {
                val m = runCatching { JSONObject(t).optJSONObject("error")?.optString("message") }.getOrNull()
                throw HttpError(r.code, "HTTP ${r.code} ${m ?: t.take(200)}")
            }
            return JSONObject(t)
        }
    }
}

interface Provider {
    val id: String
    val label: String
    val cloud: Boolean
    fun available(): Boolean
    suspend fun complete(system: String, msgs: List<Msg>, json: Boolean): String
}

/** OpenAI-compatible chat completions (Groq, Arena). */
class OpenAiCompat(
    override val id: String, private val base: String,
    private val key: () -> String, private val model: () -> String, private val name: () -> String,
    private val jsonMode: Boolean,
) : Provider {
    override val label get() = name()
    override val cloud = true
    override fun available() = key().isNotBlank()
    override suspend fun complete(system: String, msgs: List<Msg>, json: Boolean): String = withContext(Dispatchers.IO) {
        val arr = JSONArray().put(JSONObject().put("role", "system").put("content", system))
        msgs.forEach { arr.put(JSONObject().put("role", it.role).put("content", it.text)) }
        val body = JSONObject().put("model", model()).put("messages", arr).put("temperature", 0.2)
        if (json && jsonMode) body.put("response_format", JSONObject().put("type", "json_object"))
        val r = Http.postJson("$base/chat/completions", body, mapOf("Authorization" to "Bearer ${key()}"))
        r.getJSONArray("choices").getJSONObject(0).getJSONObject("message").optString("content")
    }
}

/** Gemini native API (works with both AIza… and AQ.… keys). */
class Gemini : Provider {
    override val id = "gemini"
    override val label get() = prettyGemini(Prefs.geminiModel)
    override val cloud = true
    override fun available() = Prefs.geminiKey.isNotBlank()
    override suspend fun complete(system: String, msgs: List<Msg>, json: Boolean): String = withContext(Dispatchers.IO) {
        val contents = JSONArray()
        msgs.forEach { contents.put(JSONObject().put("role", if (it.role == "assistant") "model" else "user").put("parts", JSONArray().put(JSONObject().put("text", it.text)))) }
        val gen = JSONObject().put("temperature", 0.2)
        if (json) gen.put("responseMimeType", "application/json")
        val body = JSONObject()
            .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", system))))
            .put("contents", contents).put("generationConfig", gen)
        val r = Http.postJson("https://generativelanguage.googleapis.com/v1beta/models/${Prefs.geminiModel}:generateContent", body, mapOf("x-goog-api-key" to Prefs.geminiKey))
        val parts = r.getJSONArray("candidates").getJSONObject(0).getJSONObject("content").getJSONArray("parts")
        (0 until parts.length()).joinToString("") { i -> parts.getJSONObject(i).let { p -> if (p.optBoolean("thought")) "" else p.optString("text") } }
    }
}

fun prettyGemini(id: String) = id.replace("-", " ").split(" ").joinToString(" ") { w -> if (w.firstOrNull()?.isDigit() == true) w else w.replaceFirstChar { it.uppercase() } }
fun prettyModel(id: String): String {
    val base = id.substringAfterLast('/')
    if (base.startsWith("gpt-oss")) return "GPT OSS " + base.removePrefix("gpt-oss-").uppercase()
    if (base == "coding-router-preview") return "Arena Router"
    return base.replace("-", " ")
}
