package com.orokichi.codestudio.ui

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import com.orokichi.codestudio.data.Prefs

private val MonoLight = lightColorScheme(
    primary = Color(0xFF000000), onPrimary = Color.White, primaryContainer = Color(0xFFE4E4E4), onPrimaryContainer = Color.Black,
    secondary = Color(0xFF303030), onSecondary = Color.White, secondaryContainer = Color(0xFFEDEDED), onSecondaryContainer = Color.Black,
    tertiary = Color(0xFF505050), tertiaryContainer = Color(0xFFDADADA), onTertiaryContainer = Color.Black,
    background = Color.White, onBackground = Color.Black, surface = Color.White, onSurface = Color.Black,
    surfaceVariant = Color(0xFFF0F0F0), onSurfaceVariant = Color(0xFF444444), outline = Color(0xFF8A8A8A), outlineVariant = Color(0xFFD0D0D0),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFF8F8F8), surfaceContainer = Color(0xFFF3F3F3),
    surfaceContainerHigh = Color(0xFFECECEC), surfaceContainerHighest = Color(0xFFE6E6E6),
)
private val MonoDark = darkColorScheme(
    primary = Color.White, onPrimary = Color.Black, primaryContainer = Color(0xFF2E2E2E), onPrimaryContainer = Color.White,
    secondary = Color(0xFFD0D0D0), onSecondary = Color.Black, secondaryContainer = Color(0xFF262626), onSecondaryContainer = Color.White,
    tertiary = Color(0xFFB0B0B0), tertiaryContainer = Color(0xFF333333), onTertiaryContainer = Color.White,
    background = Color.Black, onBackground = Color.White, surface = Color.Black, onSurface = Color.White,
    surfaceVariant = Color(0xFF1E1E1E), onSurfaceVariant = Color(0xFFBBBBBB), outline = Color(0xFF777777), outlineVariant = Color(0xFF333333),
    surfaceContainerLowest = Color.Black, surfaceContainerLow = Color(0xFF0E0E0E), surfaceContainer = Color(0xFF141414),
    surfaceContainerHigh = Color(0xFF1C1C1C), surfaceContainerHighest = Color(0xFF242424),
)

@Composable
fun CodeStudioTheme(content: @Composable () -> Unit) {
    val tick by Prefs.changes.collectAsState()
    val ctx = LocalContext.current
    val dark = when (Prefs.dark) { "dark" -> true; "light" -> false; else -> isSystemInDarkTheme() }
    val dynamic = Prefs.palette == "dynamic" && Build.VERSION.SDK_INT >= 31
    val scheme = when {
        dynamic && dark -> dynamicDarkColorScheme(ctx)
        dynamic -> dynamicLightColorScheme(ctx)
        dark -> MonoDark
        else -> MonoLight
    }
    @Suppress("UNUSED_EXPRESSION") tick
    MaterialExpressiveTheme(colorScheme = scheme, motionScheme = MotionScheme.expressive(), content = content)
}
