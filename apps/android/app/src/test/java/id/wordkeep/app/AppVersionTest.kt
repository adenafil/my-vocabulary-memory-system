package id.wordkeep.app

import org.junit.Assert.assertEquals
import org.junit.Test

class AppVersionTest {
    @Test
    fun buildConfigVersionFollowsVersioningScheme() {
        assertEquals("0.1.0", BuildConfig.VERSION_NAME)
        assertEquals(expectedVersionCode(BuildConfig.VERSION_NAME), BuildConfig.VERSION_CODE)
    }

    @Test
    fun versioningSchemeExamples() {
        assertEquals(10099, expectedVersionCode("0.1.0"))
        assertEquals(1_000_001, expectedVersionCode("1.0.0-beta.1"))
        assertEquals(1_000_099, expectedVersionCode("1.0.0"))
    }

    private fun expectedVersionCode(versionName: String): Int {
        val match = requireNotNull(
            Regex("""^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$""").matchEntire(versionName),
        ) { "Invalid versionName: $versionName" }
        val (major, minor, patch, beta) = match.destructured
        val pre = if (beta.isEmpty()) 99 else beta.toInt()
        return major.toInt() * 1_000_000 + minor.toInt() * 10_000 + patch.toInt() * 100 + pre
    }
}
