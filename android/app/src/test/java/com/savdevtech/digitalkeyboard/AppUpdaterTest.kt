package com.savdevtech.digitalkeyboard

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdaterTest {

    @Test
    fun comparesSemanticVersionsCorrectly() {
        assertTrue(AppUpdater.compareVersions("6.5.0", "6.4.0") > 0)
        assertTrue(AppUpdater.compareVersions("v6.10.0", "6.5.0") > 0)
        assertTrue(AppUpdater.compareVersions("7.0.0", "6.9.9") > 0)
        assertEquals(0, AppUpdater.compareVersions("v6.5", "6.5.0"))
        assertTrue(AppUpdater.compareVersions("6.4.0", "6.5.0") < 0)
    }

    @Test
    fun acceptsOnlyTrustedGitHubReleaseUrls() {
        assertTrue(
            AppUpdater.isTrustedGitHubUrl(
                "https://github.com/SAVDEV-TECH/digital-keyboard/releases/download/v6.5.0/DigitalKeyboard.apk"
            )
        )
        assertTrue(
            AppUpdater.isTrustedGitHubUrl(
                "https://objects.githubusercontent.com/github-production-release-asset/12345"
            )
        )
        assertTrue(
            AppUpdater.isTrustedGitHubUrl(
                "https://release-assets.githubusercontent.com/assets/abc"
            )
        )
        // Reject HTTP, other repos, or arbitrary domains
        assertFalse(
            AppUpdater.isTrustedGitHubUrl(
                "http://github.com/SAVDEV-TECH/digital-keyboard/releases/download/v6.5.0/DigitalKeyboard.apk"
            )
        )
        assertFalse(
            AppUpdater.isTrustedGitHubUrl(
                "https://github.com/other-user/other-repo/releases/download/v1.0/app.apk"
            )
        )
        assertFalse(
            AppUpdater.isTrustedGitHubUrl("https://evil.example.com/DigitalKeyboard.apk")
        )
    }
}
