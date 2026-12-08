package com.orokichi.codestudio.ui

import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Build
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Phone
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material.icons.filled.Share
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ElevatedCard
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LargeFlexibleTopAppBar
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LoadingIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.ShortNavigationBar
import androidx.compose.material3.ShortNavigationBarItem
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.orokichi.codestudio.agent.Agent
import com.orokichi.codestudio.agent.AgentAccessibilityService
import com.orokichi.codestudio.ai.Gemma
import com.orokichi.codestudio.ai.Router
import com.orokichi.codestudio.data.Notes
import com.orokichi.codestudio.data.Prefs
import com.orokichi.codestudio.remote.Remote
import kotlinx.coroutines.launch

private data class Tab(val label: String, val icon: ImageVector)
private val TABS = listOf(Tab("エージェント", Icons.Filled.Build), Tab("リモート", Icons.Filled.Phone), Tab("ノート", Icons.AutoMirrored.Filled.List), Tab("設定", Icons.Filled.Settings))

@Composable
fun AppRoot() {
    var tab by rememberSaveable { mutableIntStateOf(0) }
    val scroll = TopAppBarDefaults.exitUntilCollapsedScrollBehavior()
    val used by Router.lastUsed.collectAsState()
    Scaffold(
        modifier = Modifier.nestedScroll(scroll.nestedScrollConnection),
        topBar = {
            LargeFlexibleTopAppBar(
                title = { Text(if (tab == 0) "Code Studio" else TABS[tab].label, fontWeight = FontWeight.SemiBold) },
                subtitle = { Text(if (tab == 0) (if (used.isBlank()) "エージェント 3.0" else "モデル: $used") else "Code Studio 3.0") },
                scrollBehavior = scroll,
            )
        },
        bottomBar = {
            ShortNavigationBar {
                TABS.forEachIndexed { i, t -> ShortNavigationBarItem(selected = tab == i, onClick = { tab = i }, icon = { Icon(t.icon, null) }, label = { Text(t.label) }) }
            }
        },
    ) { pad ->
        AnimatedContent(tab, label = "tab") { t ->
            Box(Modifier.padding(pad).fillMaxSize().imePadding()) {
                when (t) { 0 -> AgentScreen(); 1 -> RemoteScreen(); 2 -> NotesScreen(); else -> SettingsScreen() }
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(bottom = 8.dp, start = 4.dp))
        ElevatedCard(shape = RoundedCornerShape(28.dp), colors = CardDefaults.elevatedCardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
            Column(Modifier.padding(20.dp).animateContentSize(), verticalArrangement = Arrangement.spacedBy(12.dp)) { content() }
        }
    }
}

// ======================= Agent =======================
@Composable
private fun AgentScreen() {
    val ctx = LocalContext.current
    val run by Agent.run.collectAsState()
    val a11y by AgentAccessibilityService.connected.collectAsState()
    val reason by Router.lastReason.collectAsState()
    var task by rememberSaveable { mutableStateOf("") }
    LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
        if (!a11y) item { SetupCard() }
        item {
            Section("依頼") {
                OutlinedTextField(task, { task = it }, Modifier.fillMaxWidth(), minLines = 3, shape = RoundedCornerShape(20.dp),
                    placeholder = { Text("例: Chrome で明日の岡山の天気を調べてノートにまとめて") })
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    val running = run?.status == "running" || run?.status == "waiting_unlock"
                    if (running) {
                        Button(onClick = { Agent.stop() }, shapes = ButtonDefaults.shapes(), colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)) {
                            Icon(Icons.Filled.Close, null); Spacer(Modifier.width(8.dp)); Text("停止")
                        }
                    } else {
                        Button(onClick = { if (task.isNotBlank() && Agent.start(task.trim())) Unit }, enabled = task.isNotBlank(), shapes = ButtonDefaults.shapes()) {
                            Icon(Icons.AutoMirrored.Filled.Send, null); Spacer(Modifier.width(8.dp)); Text("実行")
                        }
                    }
                    Text(Router.order(com.orokichi.codestudio.ai.Kind.STEP).firstOrNull()?.label ?: "モデル未設定", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (reason.isNotBlank()) Text("自動切り替え: $reason", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        run?.let { r ->
            item {
                Section(if (r.source == "pc") "Chromebook からの依頼" else "実行状況") {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        if (r.status == "running" || r.status == "waiting_unlock") { LoadingIndicator(Modifier.size(40.dp)); Spacer(Modifier.width(12.dp)) }
                        Column(Modifier.weight(1f)) {
                            Text(r.task, style = MaterialTheme.typography.titleMedium, maxLines = 3, overflow = TextOverflow.Ellipsis)
                            Text("${Agent.statusJa(r.status)} ・ ${r.steps.size} ステップ", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    if (r.status == "waiting_unlock") Text("スマホのロックを解除すると自動で始まります。", color = MaterialTheme.colorScheme.tertiary)
                    if (r.plan.isNotEmpty()) Text(r.plan.mapIndexed { i, s -> "${i + 1}. $s" }.joinToString("\n"), style = MaterialTheme.typography.bodyMedium)
                    if (r.summary.isNotBlank()) { HorizontalDivider(); Text(r.summary, style = MaterialTheme.typography.bodyMedium) }
                    if (r.status != "running") TextButton(onClick = { Agent.returnToApp() }) { Text("ログはノートに保存されています") }
                }
            }
            items(r.steps.reversed(), key = { "${r.id}-${it.n}-${it.action}" }) { s ->
                Card(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), shape = RoundedCornerShape(20.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)) {
                    Column(Modifier.padding(14.dp)) {
                        Text("${s.n}. ${actionJa(s.action)}", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        if (s.thought.isNotBlank()) Text(s.thought, style = MaterialTheme.typography.bodyMedium)
                        if (s.result.isNotBlank()) Text(s.result.take(240), style = MaterialTheme.typography.bodySmall, fontFamily = FontFamily.Monospace, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (s.model.isNotBlank()) Text(s.model, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline)
                    }
                }
            }
        }
    }
}

private fun actionJa(a: String) = mapOf("tap" to "タップ", "long_press" to "長押し", "type" to "キーボード入力", "key" to "キー", "scroll" to "スクロール", "back" to "戻る", "home" to "ホーム",
    "recents" to "最近のアプリ", "notifications" to "通知", "launch" to "アプリ起動", "open_url" to "URL を開く", "wait" to "待機", "web_search" to "Web 検索", "fetch_page" to "ページを読む",
    "note" to "ノートに記録", "finish" to "完了")[a] ?: a

@SuppressLint("BatteryLife")
@Composable
private fun SetupCard() {
    val ctx = LocalContext.current
    Section("はじめに") {
        Row(verticalAlignment = Alignment.CenterVertically) { Icon(Icons.Filled.Warning, null, tint = MaterialTheme.colorScheme.error); Spacer(Modifier.width(8.dp)); Text("ユーザー補助がオフです", style = MaterialTheme.typography.titleMedium) }
        Text("設定 → ユーザー補助 → 「Code Studio エージェント」をオンにすると、エージェントが画面を読み取り、タップ・キーボード入力・スクロールなどを行えます。オンにできない場合は、アプリ情報の右上メニューから「制限付き設定を許可」を先に選んでください。")
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Button(onClick = { ctx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }, shapes = ButtonDefaults.shapes()) { Text("ユーザー補助を開く") }
            OutlinedButton(onClick = { ctx.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }, shapes = ButtonDefaults.shapes()) { Text("アプリ情報") }
        }
    }
}

// ======================= Remote =======================
@Composable
private fun RemoteScreen() {
    val tick by Prefs.changes.collectAsState()
    val state by Remote.state.collectAsState()
    val log by Remote.log.collectAsState()
    @Suppress("UNUSED_EXPRESSION") tick
    LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            Section("Chromebook と接続") {
                if (!Remote.paired) {
                    Text("Chromebook の Code Studio から、このスマホをエージェントで操作できます。Chromebook 側で「AI エージェントでスマートフォンを使用していいですか？」を許可すると、スマホでは確認なしで実行されます（ロック解除中のみ）。")
                    Button(onClick = { Remote.newPairing() }, shapes = ButtonDefaults.shapes()) { Text("ペアリングコードを作成") }
                } else {
                    Text("ペアリングコード", style = MaterialTheme.typography.labelLarge)
                    Text(Remote.code(), style = MaterialTheme.typography.displaySmall.copy(fontFamily = FontFamily.Monospace, fontSize = 30.sp), fontWeight = FontWeight.Bold)
                    Text("Chromebook の Code Studio → ホーム → スマホ で、このコードを入力してください。通信はこのコードから作った鍵で端末間暗号化されます。", style = MaterialTheme.typography.bodySmall)
                    Text("状態: $state", style = MaterialTheme.typography.bodyMedium)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilledTonalButton(onClick = { Remote.newPairing() }, shapes = ButtonDefaults.shapes()) { Icon(Icons.Filled.Refresh, null); Spacer(Modifier.width(6.dp)); Text("コードを変更") }
                        OutlinedButton(onClick = { Remote.unpair() }, shapes = ButtonDefaults.shapes()) { Text("接続を解除") }
                    }
                }
            }
        }
        if (Remote.paired) item {
            Section("動作") {
                ToggleRow("バックグラウンドで待機", "Chromebook からの依頼をいつでも受け付けます", Prefs.remoteOn) { Prefs.remoteOn = it; Remote.restart() }
                ToggleRow("許可済みの依頼を自動実行", "Chromebook で許可された依頼は、スマホで確認せずに実行します", Prefs.remoteAutoRun) { Prefs.remoteAutoRun = it }
            }
        }
        if (log.isNotEmpty()) item { Section("履歴") { log.forEach { Text(it, style = MaterialTheme.typography.bodySmall) } } }
    }
}

@Composable
private fun ToggleRow(title: String, sub: String, value: Boolean, onChange: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().clickable { onChange(!value) }) {
        Column(Modifier.weight(1f)) { Text(title, style = MaterialTheme.typography.titleSmall); Text(sub, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        Switch(value, onChange)
    }
}

// ======================= Notes =======================
@Composable
private fun NotesScreen() {
    val ctx = LocalContext.current
    val notes by Notes.all.collectAsState()
    var open by remember { mutableStateOf<String?>(null) }
    LazyColumn(contentPadding = PaddingValues(vertical = 8.dp)) {
        if (notes.isEmpty()) item { Text("まだノートはありません。エージェントの操作ログや読み取った情報がここに保存されます。", Modifier.padding(24.dp)) }
        items(notes, key = { it.id }) { n ->
            Card(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clickable { open = if (open == n.id) null else n.id }, shape = RoundedCornerShape(24.dp),
                colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)) {
                Column(Modifier.padding(16.dp).animateContentSize()) {
                    Text(n.title.ifBlank { "無題" }, style = MaterialTheme.typography.titleMedium)
                    Text(java.text.SimpleDateFormat("M/d HH:mm", java.util.Locale.JAPAN).format(java.util.Date(n.updated)), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    AnimatedVisibility(open == n.id) {
                        Column {
                            Spacer(Modifier.height(8.dp))
                            Text(n.body, style = MaterialTheme.typography.bodySmall)
                            Row {
                                IconButton(onClick = { ctx.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, n.body), "共有").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }) { Icon(Icons.Filled.Share, "共有") }
                                IconButton(onClick = { Notes.delete(n.id) }) { Icon(Icons.Filled.Delete, "削除") }
                            }
                        }
                    }
                }
            }
        }
    }
}

// ======================= Settings =======================
@SuppressLint("BatteryLife")
@Composable
private fun SettingsScreen() {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val tick by Prefs.changes.collectAsState()
    val resumed by MainActivity.resumed.collectAsState()
    val a11y by AgentAccessibilityService.connected.collectAsState()
    val dl by Gemma.progress.collectAsState()
    val backend by Gemma.backend.collectAsState()
    @Suppress("UNUSED_EXPRESSION") tick; @Suppress("UNUSED_EXPRESSION") resumed
    val pm = ctx.getSystemService(PowerManager::class.java)
    LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
        item {
            Section("権限") {
                PermRow("ユーザー補助（画面の読み取り・操作・キーボード入力）", a11y) { ctx.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                PermRow("バックグラウンドで実行（電池の最適化を除外）", pm.isIgnoringBatteryOptimizations(ctx.packageName)) {
                    ctx.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
                PermRow("通知", androidx.core.app.NotificationManagerCompat.from(ctx).areNotificationsEnabled()) {
                    ctx.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                }
            }
        }
        item {
            Section("モデルの切り替え") {
                Text("計画は賢いモデル、1 手ずつの操作は速いモデルに自動で振り分け、失敗や制限時は次のモデルに切り替えます。オフライン時は端末内の Gemma を使います。", style = MaterialTheme.typography.bodySmall)
                Seg(listOf("auto" to "自動", "cloud" to "クラウド優先", "local" to "端末優先"), Prefs.route) { Prefs.route = it }
                KeyField("Groq API キー", Prefs.groqKey) { Prefs.groqKey = it }
                KeyField("Gemini API キー", Prefs.geminiKey) { Prefs.geminiKey = it }
                KeyField("Arena API キー", Prefs.arenaKey) { Prefs.arenaKey = it }
                PlainField("Groq モデル", Prefs.groqModel) { Prefs.groqModel = it }
                PlainField("Gemini モデル", Prefs.geminiModel) { Prefs.geminiModel = it }
                PlainField("Arena モデル", Prefs.arenaModel) { Prefs.arenaModel = it }
            }
        }
        item {
            Section("端末内 AI（Gemma 4 E2B）") {
                when {
                    Gemma.downloaded() -> {
                        Text("ダウンロード済み（約 2.6 GB）${if (backend.isNotBlank()) " ・ $backend で実行中" else ""}")
                        ToggleRow("自動切り替えに使う", "オフライン時・API の制限時に使います", Prefs.useGemma) { Prefs.useGemma = it }
                        OutlinedButton(onClick = { scope.launch { Gemma.delete(); Prefs.put("tick", System.currentTimeMillis()) } }, shapes = ButtonDefaults.shapes()) { Icon(Icons.Filled.Delete, null); Spacer(Modifier.width(6.dp)); Text("削除して容量を空ける") }
                    }
                    dl >= 0f -> {
                        Text("ダウンロード中 ${(dl * 100).toInt()}%")
                        LinearProgressIndicator(progress = { dl }, modifier = Modifier.fillMaxWidth())
                        TextButton(onClick = { Gemma.cancelDownload(ctx) }) { Text("キャンセル") }
                    }
                    else -> {
                        Text("Google の Gemma 4 E2B（Apache 2.0）を端末にダウンロードすると、ネットなしでもエージェントが動きます。Wi-Fi 推奨・約 2.6 GB。")
                        Button(onClick = { Gemma.download(ctx) }, shapes = ButtonDefaults.shapes()) { Text("ダウンロード") }
                    }
                }
            }
        }
        item {
            Section("見た目") {
                Seg(listOf("dynamic" to "ダイナミックカラー", "mono" to "モノクロ"), Prefs.palette) { Prefs.palette = it }
                Seg(listOf("system" to "端末に合わせる", "light" to "ライト", "dark" to "ダーク"), Prefs.dark) { Prefs.dark = it }
            }
        }
        item {
            Section("エージェント") {
                Text("1 回のタスクの最大ステップ数: ${Prefs.maxSteps}")
                Seg(listOf("20" to "20", "40" to "40", "80" to "80"), Prefs.maxSteps.toString()) { Prefs.maxSteps = it.toInt() }
            }
        }
        item { Text("Code Studio 3.0 for Android", Modifier.padding(24.dp), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.outline) }
    }
}

@Composable
private fun PermRow(label: String, ok: Boolean, onClick: () -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth()) {
        Icon(if (ok) Icons.Filled.Check else Icons.Filled.Warning, null, tint = if (ok) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error)
        Spacer(Modifier.width(12.dp))
        Text(label, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
        if (!ok) FilledTonalButton(onClick = onClick, shapes = ButtonDefaults.shapes()) { Text("許可") }
    }
}

@Composable
private fun Seg(opts: List<Pair<String, String>>, value: String, onPick: (String) -> Unit) {
    SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
        opts.forEachIndexed { i, (v, l) ->
            SegmentedButton(selected = value == v, onClick = { onPick(v) }, shape = SegmentedButtonDefaults.itemShape(i, opts.size)) { Text(l, maxLines = 1) }
        }
    }
}

@Composable
private fun KeyField(label: String, value: String, onSave: (String) -> Unit) {
    var v by remember(value) { mutableStateOf(value) }
    OutlinedTextField(v, { v = it; onSave(it) }, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true, shape = RoundedCornerShape(16.dp),
        visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password))
}

@Composable
private fun PlainField(label: String, value: String, onSave: (String) -> Unit) {
    var v by remember(value) { mutableStateOf(value) }
    OutlinedTextField(v, { v = it; onSave(it) }, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true, shape = RoundedCornerShape(16.dp))
}
