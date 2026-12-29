package com.savdevtech.digitalkeyboard

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class SavedLaptop(
    val url: String,
    val name: String,
    val version: String = "",
    val lastUsedMs: Long = System.currentTimeMillis(),
)

class SavedLaptopsStore(context: Context) {
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun list(): List<SavedLaptop> {
        val raw = prefs.getString(KEY_LAPTOPS, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            buildList {
                for (i in 0 until arr.length()) {
                    val obj = arr.optJSONObject(i) ?: continue
                    val url = obj.optString("url").trim()
                    if (url.isEmpty()) continue
                    add(
                        SavedLaptop(
                            url = url,
                            name = obj.optString("name").ifBlank { "Windows Laptop" },
                            version = obj.optString("version", ""),
                            lastUsedMs = obj.optLong("lastUsedMs", 0L),
                        )
                    )
                }
            }.sortedByDescending { it.lastUsedMs }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun upsert(url: String, name: String, version: String = "") {
        val existing = list().filterNot { it.url.equals(url, ignoreCase = true) }
        val updated = listOf(
            SavedLaptop(
                url = url,
                name = name.ifBlank { "Windows Laptop" },
                version = version,
                lastUsedMs = System.currentTimeMillis(),
            )
        ) + existing.take(MAX_SAVED - 1)
        saveAll(updated)
    }

    fun remove(url: String) {
        saveAll(list().filterNot { it.url.equals(url, ignoreCase = true) })
    }

    private fun saveAll(items: List<SavedLaptop>) {
        val arr = JSONArray()
        for (item in items) {
            arr.put(
                JSONObject().apply {
                    put("url", item.url)
                    put("name", item.name)
                    put("version", item.version)
                    put("lastUsedMs", item.lastUsedMs)
                }
            )
        }
        prefs.edit().putString(KEY_LAPTOPS, arr.toString()).apply()
    }

    companion object {
        private const val PREFS_NAME = "digital_keyboard_android"
        private const val KEY_LAPTOPS = "saved_laptops_v1"
        private const val MAX_SAVED = 10
    }
}
