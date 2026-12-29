package com.savdevtech.digitalkeyboard

import java.net.URI

object LaptopUrlUtils {
    const val DEFAULT_PORT = 8765

    /**
     * Normalize a scanned QR payload or manually typed laptop address into a clean
     * http(s)://host:port URL, or return null if invalid/unsafe.
     */
    fun normalizeLaptopUrl(raw: String): String? {
        val trimmed = raw.trim()
        if (trimmed.isEmpty() || trimmed.any { it.isWhitespace() }) {
            return null
        }

        val withScheme = if (trimmed.contains("://")) {
            trimmed
        } else {
            "http://$trimmed"
        }

        val uri = try {
            URI(withScheme)
        } catch (_: Exception) {
            return null
        }

        val scheme = uri.scheme?.lowercase() ?: return null
        if (scheme != "http" && scheme != "https") {
            return null
        }

        val host = uri.host?.trim()?.lowercase()
        if (host.isNullOrEmpty()) {
            return null
        }

        val port = when {
            uri.port in 1..65535 -> uri.port
            uri.port == -1 && !trimmed.contains("://") -> DEFAULT_PORT
            else -> uri.port
        }

        val portSuffix = if (port > 0) ":$port" else ""
        return "$scheme://$host$portSuffix"
    }

    /**
     * Returns true only for private local-network hosts where a self-signed
     * Digital Keyboard TLS certificate may be used.
     */
    fun isPrivateLanHost(host: String?): Boolean {
        val h = host?.trim()?.lowercase() ?: return false
        if (h == "localhost" || h.endsWith(".local")) return true
        val parts = h.split(".")
        if (parts.size != 4) return false
        val nums = parts.map { it.toIntOrNull() ?: return false }
        if (nums.any { it !in 0..255 }) return false
        val (a, b, _, _) = nums
        return a == 10 ||
            a == 127 ||
            (a == 192 && b == 168) ||
            (a == 172 && b in 16..31)
    }
}
