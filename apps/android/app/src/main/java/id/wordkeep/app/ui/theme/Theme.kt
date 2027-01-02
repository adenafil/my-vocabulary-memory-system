package id.wordkeep.app.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

// Starter theme stub with the Claude palette. The full token set, typography,
// and shapes are defined in #157.

private val LightColors = lightColorScheme(
    primary = Color(0xFF141413),
    onPrimary = Color(0xFFFAF9F5),
    background = Color(0xFFFCFCFB),
    onBackground = Color(0xFF141413),
    surface = Color(0xFFFFFFFF),
    onSurface = Color(0xFF141413),
    surfaceVariant = Color(0xFFF4F4F2),
    onSurfaceVariant = Color(0xFF666666),
    outline = Color(0xFFE7E7E4),
    error = Color(0xFFB23A2E),
    onError = Color(0xFFFFFFFF),
)

private val DarkColors = darkColorScheme(
    primary = Color(0xFFFAF9F5),
    onPrimary = Color(0xFF141413),
    background = Color(0xFF262624),
    onBackground = Color(0xFFFAF9F5),
    surface = Color(0xFF30302E),
    onSurface = Color(0xFFFAF9F5),
    surfaceVariant = Color(0xFF30302E),
    onSurfaceVariant = Color(0xFFB8B5AC),
    outline = Color(0xFF3D3D3A),
    error = Color(0xFFE79A8C),
    onError = Color(0xFF141413),
)

@Composable
fun WordkeepTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit,
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content,
    )
}
