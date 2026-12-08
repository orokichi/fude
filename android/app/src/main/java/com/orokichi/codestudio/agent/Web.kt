package com.orokichi.codestudio.agent

import com.orokichi.codestudio.ai.Http
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request
import java.net.URLEncoder

/** Web search (Bing RSS) and page reading for research steps. */
object Web {
    private const val UA = "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Mobile Safari/537.36"
    private fun dec(s: String) = s.replace(Regex("<!\\[CDATA\\[|]]>"), "").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace(Regex("<[^>]+>"), "").trim()

    suspend fun search(q: String): String = withContext(Dispatchers.IO) {
        val url = "https://www.bing.com/search?format=rss&setlang=ja&cc=JP&count=8&q=" + URLEncoder.encode(q, "UTF-8")
        val x = Http.client.newCall(Request.Builder().url(url).header("User-Agent", UA).build()).execute().use { it.body?.string().orEmpty() }
        val items = Regex("<item>([\\s\\S]*?)</item>").findAll(x).map { m ->
            val b = m.groupValues[1]
            fun tag(t: String) = dec(Regex("<$t>([\\s\\S]*?)</$t>").find(b)?.groupValues?.get(1).orEmpty())
            "${tag("title")}\n${tag("link")}\n${tag("description")}"
        }.toList()
        if (items.isEmpty()) "(結果なし)" else items.mapIndexed { i, s -> "[${i + 1}] $s" }.joinToString("\n\n")
    }

    suspend fun fetch(url: String): String = withContext(Dispatchers.IO) {
        if (!url.startsWith("http")) return@withContext "URL が不正です"
        Http.client.newCall(Request.Builder().url(url).header("User-Agent", UA).header("Accept-Language", "ja,en").build()).execute().use { r ->
            val type = r.header("Content-Type").orEmpty()
            if (!Regex("text|html|json|xml").containsMatchIn(type)) return@use "($type は読めません)"
            var h = (r.body?.string().orEmpty()).take(1_500_000)
            val title = Regex("<title[^>]*>([\\s\\S]*?)</title>", RegexOption.IGNORE_CASE).find(h)?.groupValues?.get(1)?.trim().orEmpty()
            h = h.replace(Regex("<(script|style|noscript|svg|nav|footer|header|aside|form|iframe)[\\s\\S]*?</\\1>", RegexOption.IGNORE_CASE), " ")
                .replace(Regex("</(p|div|li|h[1-6]|tr|section|article)>|<br\\s*/?>", RegexOption.IGNORE_CASE), "\n").replace(Regex("<[^>]+>"), " ")
                .replace("&nbsp;", " ").replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"")
                .replace(Regex("[ \\t]+"), " ").replace(Regex("\\n\\s*\\n+"), "\n").trim()
            "$title\n$url\n\n${h.take(7000)}"
        }
    }
}
