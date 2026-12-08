package com.orokichi.codestudio.data

import android.content.Context
import android.content.SharedPreferences
import kotlinx.coroutines.flow.MutableStateFlow

/** Small typed wrapper over SharedPreferences. `changes` ticks on every write so Compose can recompose. */
object Prefs {
    private lateinit var sp: SharedPreferences
    val changes = MutableStateFlow(0)

    fun init(c: Context) { sp = c.getSharedPreferences("cs", Context.MODE_PRIVATE) }
    fun str(k: String, d: String = "") = sp.getString(k, d) ?: d
    fun bool(k: String, d: Boolean = false) = sp.getBoolean(k, d)
    fun int(k: String, d: Int) = sp.getInt(k, d)
    fun long(k: String, d: Long) = sp.getLong(k, d)
    fun put(k: String, v: Any?) {
        sp.edit().apply {
            when (v) {
                null -> remove(k)
                is String -> putString(k, v)
                is Boolean -> putBoolean(k, v)
                is Int -> putInt(k, v)
                is Long -> putLong(k, v)
                else -> putString(k, v.toString())
            }
        }.apply()
        changes.value++
    }

    // AI
    var groqKey get() = str("groqKey"); set(v) = put("groqKey", v.trim())
    var geminiKey get() = str("geminiKey"); set(v) = put("geminiKey", v.trim())
    var arenaKey get() = str("arenaKey"); set(v) = put("arenaKey", v.trim())
    var groqModel get() = str("groqModel", "openai/gpt-oss-120b"); set(v) = put("groqModel", v.trim())
    var geminiModel get() = str("geminiModel", "gemini-4-neon"); set(v) = put("geminiModel", v.trim())
    var arenaModel get() = str("arenaModel", "coding-router-preview"); set(v) = put("arenaModel", v.trim())
    /** auto | cloud | local */
    var route get() = str("route", "auto"); set(v) = put("route", v)
    var useGemma get() = bool("useGemma", true); set(v) = put("useGemma", v)
    var maxSteps get() = int("maxSteps", 40); set(v) = put("maxSteps", v)

    // Look
    /** dynamic | mono */
    var palette get() = str("palette", "dynamic"); set(v) = put("palette", v)
    /** system | light | dark */
    var dark get() = str("dark", "system"); set(v) = put("dark", v)

    // Remote (Chromebook)
    var remoteTopic get() = str("remoteTopic"); set(v) = put("remoteTopic", v)
    var remoteKey get() = str("remoteKey"); set(v) = put("remoteKey", v)
    var remotePc get() = str("remotePc"); set(v) = put("remotePc", v)
    var remoteOn get() = bool("remoteOn", true); set(v) = put("remoteOn", v)
    var remoteAutoRun get() = bool("remoteAutoRun", true); set(v) = put("remoteAutoRun", v)
    var remoteSince get() = str("remoteSince"); set(v) = put("remoteSince", v)

    var gemmaDownloadId get() = long("gemmaDl", -1L); set(v) = put("gemmaDl", v)
}
