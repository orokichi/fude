package com.orokichi.codestudio;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/** Foreground service that keeps the process alive while the agent works in other apps. */
public class AgentRunService extends Service {
    static final String CH = "agent";
    private PowerManager.WakeLock lock;

    static void channel(Context c) {
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm.getNotificationChannel(CH) == null) nm.createNotificationChannel(new NotificationChannel(CH, "エージェント", NotificationManager.IMPORTANCE_LOW));
    }

    static Notification build(Context c, String title, String text) {
        channel(c);
        PendingIntent pi = PendingIntent.getActivity(c, 0, new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(c, CH).setSmallIcon(android.R.drawable.ic_menu_manage).setContentTitle(title).setContentText(text).setContentIntent(pi).setOngoing(false).build();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        Notification n = build(this, "Code Studio エージェント", "実行中… タップで戻る");
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
        if (lock == null) { lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "codestudio:agent"); lock.acquire(30 * 60 * 1000L); }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() { if (lock != null && lock.isHeld()) lock.release(); super.onDestroy(); }

    @Override
    public IBinder onBind(Intent i) { return null; }
}
