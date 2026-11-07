package com.erezlon.muse.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

// Ink on parchment, with a gold accent for the AI.
private val Ink = Color(0xFF2E2A4A)
private val InkLight = Color(0xFF5B5680)
private val Parchment = Color(0xFFFBF7EF)
private val ParchmentDeep = Color(0xFFF1EADC)
private val Gold = Color(0xFFB8862B)
private val GoldSoft = Color(0xFFF6E7C6)

private val LightColors = lightColorScheme(
    primary = Ink,
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE4E0F4),
    onPrimaryContainer = Ink,
    secondary = InkLight,
    secondaryContainer = ParchmentDeep,
    onSecondaryContainer = Ink,
    tertiary = Gold,
    tertiaryContainer = GoldSoft,
    onTertiaryContainer = Color(0xFF4A3500),
    background = Parchment,
    onBackground = Color(0xFF1E1B2E),
    surface = Parchment,
    onSurface = Color(0xFF1E1B2E),
    surfaceVariant = ParchmentDeep,
    onSurfaceVariant = Color(0xFF4F4B63),
    outline = Color(0xFF8E8AA3),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFFC9C3F0),
    onPrimary = Ink,
    primaryContainer = Color(0xFF44405F),
    onPrimaryContainer = Color(0xFFE4E0F4),
    secondary = Color(0xFFBDB8D6),
    secondaryContainer = Color(0xFF2F2C40),
    onSecondaryContainer = Color(0xFFE4E0F4),
    tertiary = Color(0xFFE8C06A),
    tertiaryContainer = Color(0xFF5A4410),
    onTertiaryContainer = GoldSoft,
    background = Color(0xFF17151F),
    onBackground = Color(0xFFEAE6F0),
    surface = Color(0xFF17151F),
    onSurface = Color(0xFFEAE6F0),
    surfaceVariant = Color(0xFF2A2738),
    onSurfaceVariant = Color(0xFFC6C2D6),
    outline = Color(0xFF8E8AA3),
)

val MuseTypography = Typography(
    headlineMedium = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold, fontSize = 28.sp, lineHeight = 34.sp),
    titleLarge = TextStyle(fontFamily = FontFamily.Serif, fontWeight = FontWeight.SemiBold, fontSize = 22.sp, lineHeight = 28.sp),
    titleMedium = TextStyle(fontWeight = FontWeight.SemiBold, fontSize = 16.sp, lineHeight = 22.sp),
    bodyLarge = TextStyle(fontSize = 16.sp, lineHeight = 24.sp),
    bodyMedium = TextStyle(fontSize = 14.sp, lineHeight = 20.sp),
    labelLarge = TextStyle(fontWeight = FontWeight.Medium, fontSize = 14.sp),
)

@Composable
fun MuseTheme(useDynamicColor: Boolean = false, content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val colors = when {
        useDynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            val ctx = LocalContext.current
            if (dark) dynamicDarkColorScheme(ctx) else dynamicLightColorScheme(ctx)
        }
        dark -> DarkColors
        else -> LightColors
    }
    MaterialTheme(colorScheme = colors, typography = MuseTypography, content = content)
}
