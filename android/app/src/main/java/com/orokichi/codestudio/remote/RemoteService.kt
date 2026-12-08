package com.orokichi.codestudio.remote

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import com.orokichi.codestudio.CodeStudioApp
import com.orokichi.codestudio.agent.AgentService

/** Low-priority foreground service that keeps the encrypted Chromebook channel open in the background. */
class RemoteService : Service() {
    override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int {
        val n = AgentService.notification(this, "Chromebook と接続中", "許可された依頼を自動で実行します", ongoing = false, channel = CodeStudioApp.CH_REMOTE)
        try { if (Build.VERSION.SDK_INT >= 34) startForeground(21, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE) else startForeground(21, n) } catch (t: Throwable) { stopSelf(); return START_NOT_STICKY }
        Remote.listen()
        return START_STICKY
    }
    override fun onBind(i: Intent?): IBinder? = null
}
