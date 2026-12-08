package com.orokichi.codestudio.ai

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.PowerManager
import com.orokichi.codestudio.CodeStudioApp
import com.orokichi.codestudio.data.Prefs
import kotlinx.coroutines.flow.MutableStateFlow

enum class Kind { PLAN, STEP }

/**
 * Picks a model per call and fails over automatically.
 *  - PLAN (heavy reasoning): Gemini → Arena → Groq → Gemma
 *  - STEP (one screen action, needs speed): Groq → Gemini → Arena → Gemma
 *  - Offline: Gemma only. Hot device / battery saver / low battery: Gemma only as a last resort.
 *  - A provider that fails (429, 5xx, timeout) cools down for 60 s and the next one is used.
 */
object Router {
    val groq = OpenAiCompat("groq", "https://api.groq.com/openai/v1", { Prefs.groqKey }, { Prefs.groqModel }, { prettyModel(Prefs.groqModel) }, jsonMode = true)
    val arena = OpenAiCompat("arena", "https://api.arena.ai/v1", { Prefs.arenaKey }, { Prefs.arenaModel }, { prettyModel(Prefs.arenaModel) }, jsonMode = false)
    val gemini = Gemini()
    val all: List<Provider> get() = listOf(groq, gemini, arena, Gemma)
    private val cooldown = mutableMapOf<String, Long>()
    val lastUsed = MutableStateFlow("")
    val lastReason = MutableStateFlow("")

    fun online(c: Context = CodeStudioApp.app): Boolean {
        val cm = c.getSystemService(ConnectivityManager::class.java)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    /** True when running the on-device model now would be costly (heat, battery). */
    fun deviceStrained(c: Context = CodeStudioApp.app): Boolean {
        val pm = c.getSystemService(PowerManager::class.java)
        if (pm.isPowerSaveMode) return true
        if (android.os.Build.VERSION.SDK_INT >= 29 && pm.currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE) return true
        val bat = c.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)) ?: return false
        val level = bat.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) * 100 / bat.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
        val charging = bat.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) != 0
        return level < 20 && !charging
    }

    fun order(kind: Kind): List<Provider> {
        val net = online()
        val cloud = if (kind == Kind.PLAN) listOf(gemini, arena, groq) else listOf(groq, gemini, arena)
        val list = when {
            !net -> listOf(Gemma)
            Prefs.route == "cloud" -> cloud
            Prefs.route == "local" -> listOf(Gemma) + cloud
            else -> cloud + Gemma // auto
        }
        val now = System.currentTimeMillis()
        val ok = list.filter { it.available() && (cooldown[it.id] ?: 0) < now }
        // Keep the heavy on-device model as the very last resort while the device is strained.
        return if (deviceStrained() && net) ok.sortedBy { if (it.cloud) 0 else 1 } else ok
    }

    suspend fun complete(kind: Kind, system: String, msgs: List<Msg>, json: Boolean = true): Pair<String, String> {
        val list = order(kind)
        if (list.isEmpty()) throw IllegalStateException(if (!online()) "オフラインです。モデル画面で Gemma をダウンロードすると端末内で動きます" else "使えるモデルがありません。モデル画面で API キーを入れるか Gemma をダウンロードしてください")
        var last: Throwable? = null
        for (p in list) {
            try {
                val out = p.complete(system, msgs, json)
                if (out.isBlank()) throw IllegalStateException("空の応答")
                lastUsed.value = p.label
                lastReason.value = if (p === list.first()) "" else "${list.first().label} が使えないため切り替え"
                return out to p.label
            } catch (t: Throwable) {
                if (t is kotlinx.coroutines.CancellationException) throw t
                last = t
                val code = (t as? HttpError)?.code ?: 0
                cooldown[p.id] = System.currentTimeMillis() + if (code == 401 || code == 403) 600_000 else 60_000
            }
        }
        throw IllegalStateException("すべてのモデルが失敗しました: ${last?.message}")
    }
}
