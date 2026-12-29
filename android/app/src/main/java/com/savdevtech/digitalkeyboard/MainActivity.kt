package com.savdevtech.digitalkeyboard

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.savdevtech.digitalkeyboard.databinding.ActivityMainBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var store: SavedLaptopsStore

    private val qrLauncher = registerForActivityResult(ScanContract()) { result ->
        val raw = result.contents
        if (raw.isNullOrBlank()) {
            return@registerForActivityResult
        }
        val normalized = LaptopUrlUtils.normalizeLaptopUrl(raw)
        if (normalized == null) {
            showStatus(
                "That QR code isn't a valid Digital Keyboard address. Scan the QR shown in DigitalKeyboard.exe on your laptop.",
                isError = true,
            )
            return@registerForActivityResult
        }
        binding.urlInput.setText(normalized)
        connectToLaptop(normalized)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        store = SavedLaptopsStore(this)
        binding.versionBadge.text = "v${BuildConfig.VERSION_NAME}"

        binding.scanQrButton.setOnClickListener {
            hideStatus()
            val options = ScanOptions().apply {
                setCaptureActivity(QrCaptureActivity::class.java)
                setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                setPrompt("Point your camera at the QR code in DigitalKeyboard.exe")
                setBeepEnabled(false)
                setOrientationLocked(true)
            }
            qrLauncher.launch(options)
        }

        binding.connectButton.setOnClickListener {
            handleManualConnect()
        }

        binding.urlInput.setOnEditorActionListener { _, actionId, _ ->
            if (actionId == EditorInfo.IME_ACTION_GO || actionId == EditorInfo.IME_ACTION_DONE) {
                handleManualConnect()
                true
            } else {
                false
            }
        }

        binding.getWindowsButton.setOnClickListener {
            openExternalUrl(getString(R.string.website_url))
        }

        binding.privacyButton.setOnClickListener {
            openExternalUrl(getString(R.string.privacy_url))
        }

        renderSavedLaptops()
    }

    override fun onResume() {
        super.onResume()
        renderSavedLaptops()
    }

    private fun handleManualConnect() {
        val raw = binding.urlInput.text?.toString().orEmpty()
        val normalized = LaptopUrlUtils.normalizeLaptopUrl(raw)
        if (normalized == null) {
            showStatus(
                "Enter your laptop address from DigitalKeyboard.exe (for example: 192.168.1.25:8765).",
                isError = true,
            )
            return
        }
        connectToLaptop(normalized)
    }

    private fun connectToLaptop(url: String, fallbackName: String = "Windows Laptop") {
        // For local self-signed HTTPS, open directly in ControllerActivity (which handles user trust prompt)
        if (url.startsWith("https://")) {
            store.upsert(url = url, name = fallbackName)
            launchController(url, fallbackName)
            return
        }

        showStatus("Checking connection to $url…", isError = false)
        setConnectingState(true)

        lifecycleScope.launch {
            val probe = withContext(Dispatchers.IO) { probeLaptopHealth(url) }
            setConnectingState(false)
            if (probe != null) {
                val laptopName = probe.hostname.ifBlank { fallbackName }
                store.upsert(url = url, name = laptopName, version = probe.version)
                hideStatus()
                launchController(url, laptopName)
            } else {
                showStatus(
                    "Could not reach $url.\n• Make sure DigitalKeyboard.exe is open on your Windows laptop.\n• Check both devices are on the same Wi-Fi or hotspot.\n• Pause any VPN on your phone or laptop.",
                    isError = true,
                )
            }
        }
    }

    private fun launchController(url: String, laptopName: String) {
        val intent = Intent(this, ControllerActivity::class.java).apply {
            putExtra(ControllerActivity.EXTRA_URL, url)
            putExtra(ControllerActivity.EXTRA_NAME, laptopName)
        }
        startActivity(intent)
    }

    private fun renderSavedLaptops() {
        val laptops = store.list()
        binding.savedLaptopsContainer.removeAllViews()
        binding.emptySavedText.visibility = if (laptops.isEmpty()) View.VISIBLE else View.GONE

        val inflater = LayoutInflater.from(this)
        for (item in laptops) {
            val row = inflater.inflate(
                R.layout.item_saved_laptop,
                binding.savedLaptopsContainer,
                false,
            )
            val nameView = row.findViewById<TextView>(R.id.laptopName)
            val urlView = row.findViewById<TextView>(R.id.laptopUrl)
            val content = row.findViewById<View>(R.id.laptopRowContent)
            val removeBtn = row.findViewById<View>(R.id.removeLaptopButton)

            val versionTag = if (item.version.isNotBlank()) " · v${item.version}" else ""
            nameView.text = "${item.name}$versionTag"
            urlView.text = item.url

            content.setOnClickListener {
                connectToLaptop(item.url, item.name)
            }
            removeBtn.setOnClickListener {
                store.remove(item.url)
                renderSavedLaptops()
            }
            binding.savedLaptopsContainer.addView(row)
        }
    }

    private fun setConnectingState(loading: Boolean) {
        binding.connectButton.isEnabled = !loading
        binding.scanQrButton.isEnabled = !loading
    }

    private fun showStatus(message: String, isError: Boolean) {
        binding.statusMessage.visibility = View.VISIBLE
        binding.statusMessage.text = message
        binding.statusMessage.setBackgroundColor(
            getColor(if (isError) R.color.danger_tint else R.color.emerald_tint)
        )
        binding.statusMessage.setTextColor(
            getColor(if (isError) R.color.danger_text else R.color.text_primary)
        )
    }

    private fun hideStatus() {
        binding.statusMessage.visibility = View.GONE
    }

    private fun openExternalUrl(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
        } catch (_: Exception) {
            showStatus("Open $url in your browser.", isError = false)
        }
    }

    private data class HealthProbe(val hostname: String, val version: String)

    private fun probeLaptopHealth(baseUrl: String): HealthProbe? {
        var conn: HttpURLConnection? = null
        return try {
            conn = (URL("$baseUrl/health").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 3500
                readTimeout = 3500
            }
            if (conn.responseCode != 200) return null
            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)
            HealthProbe(
                hostname = json.optString("hostname", ""),
                version = json.optString("version", ""),
            )
        } catch (_: Exception) {
            null
        } finally {
            conn?.disconnect()
        }
    }
}
