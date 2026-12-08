package com.orokichi.codestudio.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import com.orokichi.codestudio.ai.Gemma
import com.orokichi.codestudio.remote.Remote
import kotlinx.coroutines.flow.MutableStateFlow

class MainActivity : ComponentActivity() {
    override fun onCreate(b: Bundle?) {
        super.onCreate(b)
        enableEdgeToEdge()
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
        Gemma.watch(this)
        Remote.ensureRunning(this)
        setContent { CodeStudioTheme { AppRoot() } }
    }

    override fun onResume() { super.onResume(); resumed.value++ }

    companion object { val resumed = MutableStateFlow(0) }
}
