package com.orokichi.codestudio.agent

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import com.orokichi.codestudio.CodeStudioApp
import com.orokichi.codestudio.ui.MainActivity

/** Foreground service: keeps the process (and the agent loop) alive while other apps are in front. */
class AgentService : Service() {
    private var lock: PowerManager.WakeLock? = null

    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        if (i?.action == "stop") { Agent.stop(); return START_NOT_STICKY }
        val n = notification(this, "エージェント実行中", i?.getStringExtra("text") ?: "タップで Code Studio に戻る", ongoing = true)
        try { if (Build.VERSION.SDK_INT >= 34) startForeground(11, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(11, n) } catch (t: Throwable) { stopSelf(); return START_NOT_STICKY }
        if (lock == null) lock = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "codestudio:agent").apply { acquire(60 * 60 * 1000L) }
        return START_NOT_STICKY
    }

    override fun onDestroy() { lock?.let { if (it.isHeld) it.release() }; super.onDestroy() }
    override fun onBind(i: Intent?): IBinder? = null

    companion object {
        fun notification(c: Context, title: String, text: String, ongoing: Boolean = false, channel: String = CodeStudioApp.CH_AGENT): Notification {
            val open = PendingIntent.getActivity(c, 0, Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
            val b = Notification.Builder(c, channel).setSmallIcon(android.R.drawable.ic_menu_manage).setContentTitle(title).setContentText(text)
                .setStyle(Notification.BigTextStyle().bigText(text)).setContentIntent(open).setOngoing(ongoing).setOnlyAlertOnce(true)
            if (ongoing) {
                val stop = PendingIntent.getService(c, 1, Intent(c, AgentService::class.java).setAction("stop"), PendingIntent.FLAG_IMMUTABLE)
                b.addAction(Notification.Action.Builder(null, "停止", stop).build())
            }
            return b.build()
        }
        fun start(c: Context, text: String) {
            val i = Intent(c, AgentService::class.java).putExtra("text", text)
            runCatching { c.startForegroundService(i) }
        }
        fun stop(c: Context) { c.stopService(Intent(c, AgentService::class.java)) }
    }
}
