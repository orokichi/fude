package com.orokichi.codestudio.data

import android.content.Context
import kotlinx.coroutines.flow.MutableStateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID

data class Note(val id: String, val title: String, val body: String, val updated: Long, val source: String)

/** Notes kept on the device (agent operation logs, research results, manual notes). */
object Notes {
    private lateinit var file: File
    val all = MutableStateFlow<List<Note>>(emptyList())

    fun init(c: Context) {
        file = File(c.filesDir, "notes.json")
        all.value = runCatching {
            val a = JSONArray(file.readText())
            (0 until a.length()).map { i -> a.getJSONObject(i).let { Note(it.getString("id"), it.optString("title"), it.optString("body"), it.optLong("updated"), it.optString("source")) } }
        }.getOrDefault(emptyList())
    }

    @Synchronized private fun save(list: List<Note>) {
        all.value = list.sortedByDescending { it.updated }
        val a = JSONArray()
        all.value.forEach { a.put(JSONObject().put("id", it.id).put("title", it.title).put("body", it.body).put("updated", it.updated).put("source", it.source)) }
        file.writeText(a.toString())
    }

    fun create(title: String, body: String = "", source: String = "manual"): String {
        val n = Note(UUID.randomUUID().toString().take(8), title, body, System.currentTimeMillis(), source)
        save(all.value + n); return n.id
    }

    fun get(id: String) = all.value.firstOrNull { it.id == id }

    @Synchronized fun append(id: String, line: String) {
        val n = get(id) ?: return
        val t = SimpleDateFormat("HH:mm:ss", Locale.JAPAN).format(Date())
        save(all.value.map { if (it.id == id) it.copy(body = it.body + "- $t $line\n", updated = System.currentTimeMillis()) else it })
    }

    fun update(id: String, title: String, body: String) = save(all.value.map { if (it.id == id) it.copy(title = title, body = body, updated = System.currentTimeMillis()) else it })
    fun delete(id: String) = save(all.value.filterNot { it.id == id })
}
