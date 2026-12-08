package com.orokichi.codestudio

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import com.orokichi.codestudio.data.Notes
import com.orokichi.codestudio.data.Prefs
import com.orokichi.codestudio.remote.Remote
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

class CodeStudioApp : Application() {
    override fun onCreate() {
        super.onCreate()
        app = this
        Prefs.init(this)
        Notes.init(this)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_AGENT, "エージェントの実行", NotificationManager.IMPORTANCE_LOW))
        nm.createNotificationChannel(NotificationChannel(CH_REMOTE, "Chromebook からの操作待ち", NotificationManager.IMPORTANCE_MIN))
        nm.createNotificationChannel(NotificationChannel(CH_DONE, "エージェントの完了", NotificationManager.IMPORTANCE_DEFAULT))
        Remote.ensureRunning(this)
    }

    companion object {
        lateinit var app: CodeStudioApp
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        const val CH_AGENT = "agent"
        const val CH_REMOTE = "remote"
        const val CH_DONE = "done"
    }
}
