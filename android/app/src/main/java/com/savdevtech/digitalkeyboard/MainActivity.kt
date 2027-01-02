package com.savdevtech.digitalkeyboard

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.LayoutInflater
import android.view.View
import android.view.inputmethod.EditorInfo
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.FileProvider
import androidx.lifecycle.lifecycleScope
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import com.savdevtech.digitalkeyboard.databinding.ActivityMainBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

class MainActivity : AppCompatActivity() {

    private lateinit var binding: ActivityMainBinding
    private lateinit var store: SavedLaptopsStore
    private var availableUpdate: ReleaseUpdate? = null
    private var isDownloadingUpdate = false
    private var pendingInstallAfterPermission = false

    private val installPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            if (!pendingInstallAfterPermission) return@registerForActivityResult
            pendingInstallAfterPermission = false
            val update = availableUpdate ?: return@registerForActivityResult
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || packageManager.canRequestPackageInstalls()) {
                startApkDownloadAndInstall(update)
            } else {
                binding.updateBannerSubtitle.text =
                    "Enable \"Allow from this source\" to install updates automatically."
            }
        }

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

        binding.updateNowButton.setOnClickListener {
            handleUpdateNowTapped()
        }

        binding.bluetoothModeButton.setOnClickListener {
            startActivity(Intent(this, BluetoothHidActivity::class.java))
        }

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
        checkAppUpdatesInBackground()
    }

    override fun onResume() {
        super.onResume()
        renderSavedLaptops()
    }

    private fun checkAppUpdatesInBackground() {
        lifecycleScope.launch {
            val update = withContext(Dispatchers.IO) {
                AppUpdater.cleanOldUpdateApks(cacheDir)
                AppUpdater.checkLatestUpdate(BuildConfig.VERSION_NAME)
            }
            if (update != null && !isFinishing && !isDestroyed) {
                availableUpdate = update
                binding.updateBannerTitle.text = "Update v${update.latestVersion} is ready!"
                binding.updateBannerSubtitle.text = if (BuildConfig.ENABLE_IN_APP_INSTALL && !update.apkDownloadUrl.isNullOrBlank()) {
                    "You have v${BuildConfig.VERSION_NAME} · Tap Update Now to install"
                } else {
                    "You have v${BuildConfig.VERSION_NAME} · Tap Update Now to get it"
                }
                binding.updateNowButton.text = "Update Now"
                binding.updateNowButton.isEnabled = true
                binding.updateProgressBar.visibility = View.GONE
                binding.updateBanner.visibility = View.VISIBLE
            }
        }
    }

    private fun handleUpdateNowTapped() {
        val update = availableUpdate ?: return
        if (isDownloadingUpdate) return

        // Play Store flavor opens Google Play (or releases page fallback) without REQUEST_INSTALL_PACKAGES
        if (!BuildConfig.ENABLE_IN_APP_INSTALL || update.apkDownloadUrl.isNullOrBlank()) {
            val marketIntent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("market://details?id=${BuildConfig.APPLICATION_ID}"),
            )
            try {
                startActivity(marketIntent)
            } catch (_: Exception) {
                openExternalUrl(update.releaseUrl)
            }
            return
        }

        // Direct APK flavor: ensure Android 8+ install permission is granted, then download & launch installer
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !packageManager.canRequestPackageInstalls()) {
            pendingInstallAfterPermission = true
            binding.updateBannerSubtitle.text =
                "Allow installing updates from Digital Keyboard, then press Back to continue…"
            val permIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:$packageName"),
            )
            try {
                installPermissionLauncher.launch(permIntent)
            } catch (_: Exception) {
                pendingInstallAfterPermission = false
                openExternalUrl(update.releaseUrl)
            }
            return
        }

        startApkDownloadAndInstall(update)
    }

    private fun startApkDownloadAndInstall(update: ReleaseUpdate) {
        val apkUrl = update.apkDownloadUrl ?: run {
            openExternalUrl(update.releaseUrl)
            return
        }
        isDownloadingUpdate = true
        binding.updateNowButton.isEnabled = false
        binding.updateNowButton.text = "0%"
        binding.updateBannerSubtitle.text = "Downloading v${update.latestVersion}…"
        binding.updateProgressBar.visibility = View.VISIBLE
        binding.updateProgressBar.isIndeterminate = false
        binding.updateProgressBar.progress = 0

        lifecycleScope.launch {
            val result = withContext(Dispatchers.IO) {
                runCatching {
                    val destFile = File(File(cacheDir, "updates"), "DigitalKeyboard-update.apk")
                    AppUpdater.downloadApk(apkUrl, destFile) { pct ->
                        runOnUiThread {
                            if (!isFinishing && !isDestroyed) {
                                binding.updateProgressBar.progress = pct
                                binding.updateNowButton.text = "$pct%"
                                binding.updateBannerSubtitle.text =
                                    "Downloading v${update.latestVersion} ($pct%)…"
                            }
                        }
                    }
                }
            }

            isDownloadingUpdate = false
            if (isFinishing || isDestroyed) return@launch

            result.onSuccess { apkFile ->
                binding.updateProgressBar.progress = 100
                binding.updateBannerSubtitle.text = "Opening installer for v${update.latestVersion}…"
                binding.updateNowButton.text = "Install"
                binding.updateNowButton.isEnabled = true
                launchApkInstaller(apkFile)
            }.onFailure { err ->
                binding.updateProgressBar.visibility = View.GONE
                binding.updateNowButton.text = "Retry"
                binding.updateNowButton.isEnabled = true
                binding.updateBannerSubtitle.text =
                    "Download failed (${err.message ?: "check internet"}). Tap Retry."
            }
        }
    }

    private fun launchApkInstaller(apkFile: File) {
        try {
            val contentUri = FileProvider.getUriForFile(
                this,
                "${BuildConfig.APPLICATION_ID}.fileprovider",
                apkFile,
            )
            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(contentUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(installIntent)
        } catch (err: Exception) {
            binding.updateBannerSubtitle.text =
                "Could not open installer (${err.message ?: "unknown error"})."
        }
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
