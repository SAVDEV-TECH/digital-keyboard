package com.savdevtech.digitalkeyboard

import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL

data class ReleaseUpdate(
    val latestVersion: String,
    val apkDownloadUrl: String?,
    val releaseUrl: String,
)

object AppUpdater {
    const val RELEASES_API_URL =
        "https://api.github.com/repos/SAVDEV-TECH/digital-keyboard/releases/latest"
    const val RELEASES_PAGE_URL =
        "https://github.com/SAVDEV-TECH/digital-keyboard/releases/latest"

    private const val MIN_APK_BYTES = 100 * 1024L
    private const val MAX_REDIRECTS = 5

    private val TRUSTED_HOSTS = setOf(
        "github.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
    )

    fun parseVersionParts(version: String): List<Int> {
        val cleaned = version.trim().removePrefix("v").removePrefix("V")
        if (cleaned.isEmpty()) return listOf(0)
        return cleaned.split(".").map { part ->
            val digits = part.takeWhile { it.isDigit() }
            digits.toIntOrNull() ?: 0
        }
    }

    /**
     * Returns > 0 if [a] is newer than [b], 0 if equal, < 0 if older.
     */
    fun compareVersions(a: String, b: String): Int {
        val pa = parseVersionParts(a)
        val pb = parseVersionParts(b)
        val maxLen = maxOf(pa.size, pb.size)
        for (i in 0 until maxLen) {
            val va = pa.getOrElse(i) { 0 }
            val vb = pb.getOrElse(i) { 0 }
            if (va != vb) return va.compareTo(vb)
        }
        return 0
    }

    /**
     * Validates that a download URL is HTTPS on GitHub's official release hosts.
     */
    fun isTrustedGitHubUrl(rawUrl: String): Boolean {
        val trimmed = rawUrl.trim()
        if (trimmed.isEmpty()) return false
        return try {
            val uri = URI(trimmed)
            val scheme = uri.scheme?.lowercase() ?: return false
            val host = uri.host?.lowercase() ?: return false
            if (scheme != "https") return false
            if (host !in TRUSTED_HOSTS) return false
            if (host == "github.com") {
                val path = (uri.path ?: "").lowercase()
                path.startsWith("/savdev-tech/digital-keyboard/")
            } else {
                true
            }
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Deletes previously staged APK update files from cache so zero storage is wasted.
     */
    fun cleanOldUpdateApks(cacheDir: File) {
        val dir = File(cacheDir, "updates")
        if (!dir.exists() || !dir.isDirectory) return
        dir.listFiles()?.forEach { file ->
            runCatching { file.delete() }
        }
    }

    /**
     * Queries GitHub Releases latest API. Returns a [ReleaseUpdate] only if a newer
     * release exists than [currentVersion]; returns null if already up to date or offline.
     */
    fun checkLatestUpdate(currentVersion: String): ReleaseUpdate? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL(RELEASES_API_URL).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 4500
                readTimeout = 4500
                setRequestProperty("Accept", "application/vnd.github+json")
                setRequestProperty("User-Agent", "DigitalKeyboard-Android/$currentVersion")
            }
            if (conn.responseCode != 200) return null
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)
            val tag = json.optString("tag_name", "").trim().removePrefix("v").removePrefix("V")
            if (tag.isEmpty()) return null
            if (compareVersions(tag, currentVersion) <= 0) return null

            val releaseUrl = json.optString("html_url", RELEASES_PAGE_URL)
                .ifBlank { RELEASES_PAGE_URL }
            var apkUrl: String? = null
            val assets = json.optJSONArray("assets")
            if (assets != null) {
                for (i in 0 until assets.length()) {
                    val asset = assets.optJSONObject(i) ?: continue
                    val name = asset.optString("name", "").lowercase()
                    val url = asset.optString("browser_download_url", "")
                    if (name.endsWith(".apk") && isTrustedGitHubUrl(url)) {
                        apkUrl = url
                        break
                    }
                }
            }
            ReleaseUpdate(
                latestVersion = tag,
                apkDownloadUrl = apkUrl,
                releaseUrl = releaseUrl,
            )
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }

    /**
     * Streams the release APK from GitHub into [destFile], validating every redirect host,
     * ZIP/APK magic header (`PK`), and minimum size.
     */
    fun downloadApk(
        downloadUrl: String,
        destFile: File,
        onProgress: (Int) -> Unit,
    ): File {
        if (!isTrustedGitHubUrl(downloadUrl)) {
            throw IllegalArgumentException("Untrusted update download URL.")
        }

        destFile.parentFile?.mkdirs()
        val partFile = File(destFile.parentFile, "${destFile.name}.part")
        if (partFile.exists()) partFile.delete()

        var currentUrl = downloadUrl
        var redirects = 0
        var activeConn: HttpURLConnection? = null

        try {
            while (true) {
                if (!isTrustedGitHubUrl(currentUrl)) {
                    throw IllegalArgumentException("Redirected to an untrusted host.")
                }
                val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                    requestMethod = "GET"
                    instanceFollowRedirects = false
                    connectTimeout = 10000
                    readTimeout = 30000
                    setRequestProperty("User-Agent", "DigitalKeyboard-Android/${BuildConfig.VERSION_NAME}")
                }
                val code = conn.responseCode
                if (code in listOf(301, 302, 303, 307, 308)) {
                    val location = conn.getHeaderField("Location")
                    conn.disconnect()
                    if (location.isNullOrBlank() || redirects >= MAX_REDIRECTS) {
                        throw IllegalStateException("Too many redirects while downloading update.")
                    }
                    currentUrl = URL(URL(currentUrl), location).toString()
                    redirects++
                    continue
                }
                if (code != 200) {
                    conn.disconnect()
                    throw IllegalStateException("Download failed with HTTP $code.")
                }
                activeConn = conn
                break
            }

            val conn = activeConn!!
            val totalBytes = conn.contentLengthLong
            var downloaded = 0L
            var lastPercent = -1

            conn.inputStream.use { input ->
                FileOutputStream(partFile).use { output ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) {
                        val read = input.read(buffer)
                        if (read < 0) break
                        output.write(buffer, 0, read)
                        downloaded += read
                        if (totalBytes > 0) {
                            val pct = ((downloaded * 100L) / totalBytes).toInt().coerceIn(0, 100)
                            if (pct != lastPercent) {
                                lastPercent = pct
                                onProgress(pct)
                            }
                        }
                    }
                }
            }

            if (downloaded < MIN_APK_BYTES) {
                partFile.delete()
                throw IllegalStateException("Downloaded APK is incomplete ($downloaded bytes).")
            }

            // Validate ZIP/APK magic bytes ("PK")
            val magic = ByteArray(2)
            partFile.inputStream().use { it.read(magic) }
            if (magic[0] != 0x50.toByte() || magic[1] != 0x4B.toByte()) {
                partFile.delete()
                throw IllegalStateException("Downloaded file is not a valid Android APK.")
            }

            if (destFile.exists()) destFile.delete()
            if (!partFile.renameTo(destFile)) {
                partFile.copyTo(destFile, overwrite = true)
                partFile.delete()
            }
            onProgress(100)
            return destFile
        } finally {
            activeConn?.disconnect()
            if (partFile.exists()) {
                runCatching { partFile.delete() }
            }
        }
    }
}
