package com.savdevtech.digitalkeyboard

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.net.http.SslError
import android.os.Bundle
import android.os.Environment
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.savdevtech.digitalkeyboard.databinding.ActivityControllerBinding

class ControllerActivity : AppCompatActivity() {

    private lateinit var binding: ActivityControllerBinding
    private var targetUrl: String = ""
    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var pendingWebPermission: PermissionRequest? = null
    private var customView: View? = null
    private var customViewCallback: WebChromeClient.CustomViewCallback? = null

    private val fileChooserLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            val callback = filePathCallback ?: return@registerForActivityResult
            filePathCallback = null
            val uris = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
            callback.onReceiveValue(uris)
        }

    private val audioPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            val req = pendingWebPermission ?: return@registerForActivityResult
            pendingWebPermission = null
            if (granted) {
                req.grant(req.resources)
            } else {
                req.deny()
            }
        }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        binding = ActivityControllerBinding.inflate(layoutInflater)
        setContentView(binding.root)

        val rawUrl = intent.getStringExtra(EXTRA_URL).orEmpty()
        targetUrl = LaptopUrlUtils.normalizeLaptopUrl(rawUrl) ?: ""
        if (targetUrl.isEmpty()) {
            finish()
            return
        }

        setupWebView()
        setupButtons()
        setupBackNavigation()

        loadTarget()
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun setupWebView() {
        val webView = binding.controllerWebView
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = true
            cacheMode = WebSettings.LOAD_NO_CACHE
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = "$userAgentString DigitalKeyboardAndroid/${BuildConfig.VERSION_NAME}"
        }

        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true)

        webView.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView?, url: String?) {
                binding.loadingSpinner.visibility = View.GONE
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: WebResourceError?,
            ) {
                if (request?.isForMainFrame == true) {
                    showErrorOverlay("Could not connect to $targetUrl (${error?.description ?: "unreachable"}).")
                }
            }

            override fun onReceivedSslError(
                view: WebView?,
                handler: SslErrorHandler?,
                error: SslError?,
            ) {
                if (handler == null) return
                val host = try {
                    Uri.parse(error?.url ?: targetUrl).host
                } catch (_: Exception) {
                    null
                }
                // Play Store safety rule: NEVER blindly proceed on public hosts.
                // For private local LAN IPs only, ask the user explicitly to trust their laptop's local cert.
                if (!LaptopUrlUtils.isPrivateLanHost(host)) {
                    handler.cancel()
                    showErrorOverlay("Blocked untrusted HTTPS certificate for $host.")
                    return
                }
                AlertDialog.Builder(this@ControllerActivity)
                    .setTitle("Trust Local Laptop Certificate?")
                    .setMessage(
                        "Your laptop ($host) is using a local self-signed HTTPS certificate generated by DigitalKeyboard.exe. Allow this local Wi-Fi connection?"
                    )
                    .setPositiveButton("Trust & Connect") { _, _ -> handler.proceed() }
                    .setNegativeButton("Cancel") { _, _ ->
                        handler.cancel()
                        finish()
                    }
                    .setCancelable(false)
                    .show()
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                this@ControllerActivity.filePathCallback?.onReceiveValue(null)
                this@ControllerActivity.filePathCallback = filePathCallback
                return try {
                    val chooserIntent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                        addCategory(Intent.CATEGORY_OPENABLE)
                        type = "*/*"
                    }
                    fileChooserLauncher.launch(chooserIntent)
                    true
                } catch (_: Exception) {
                    this@ControllerActivity.filePathCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest?) {
                if (request == null) return
                val wantsAudio = request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                if (wantsAudio) {
                    val granted = ContextCompat.checkSelfPermission(
                        this@ControllerActivity,
                        Manifest.permission.RECORD_AUDIO,
                    ) == PackageManager.PERMISSION_GRANTED
                    if (granted) {
                        request.grant(request.resources)
                    } else {
                        pendingWebPermission = request
                        audioPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    }
                } else {
                    request.deny()
                }
            }

            override fun onShowCustomView(view: View?, callback: CustomViewCallback?) {
                if (customView != null) {
                    callback?.onCustomViewHidden()
                    return
                }
                customView = view
                customViewCallback = callback
                binding.fullscreenContainer.apply {
                    removeAllViews()
                    addView(view)
                    visibility = View.VISIBLE
                }
                binding.controllerWebView.visibility = View.GONE
            }

            override fun onHideCustomView() {
                if (customView == null) return
                binding.fullscreenContainer.apply {
                    removeAllViews()
                    visibility = View.GONE
                }
                binding.controllerWebView.visibility = View.VISIBLE
                customViewCallback?.onCustomViewHidden()
                customView = null
                customViewCallback = null
            }
        }

        // Native Laptop -> Phone file download support via Android DownloadManager
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            try {
                val filename = URLUtil.guessFileName(url, contentDisposition, mimeType)
                val req = DownloadManager.Request(Uri.parse(url)).apply {
                    setMimeType(mimeType)
                    addRequestHeader("User-Agent", userAgent)
                    setTitle(filename)
                    setDescription("Downloaded from laptop via Digital Keyboard")
                    setNotificationVisibility(
                        DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                    )
                    setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename)
                }
                val dm = getSystemService(DOWNLOAD_SERVICE) as DownloadManager
                dm.enqueue(req)
                Toast.makeText(this, "Downloading $filename…", Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                Toast.makeText(this, "Could not start download.", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun setupButtons() {
        binding.retryButton.setOnClickListener {
            loadTarget()
        }
        binding.switchLaptopButton.setOnClickListener {
            finish()
        }
    }

    private fun setupBackNavigation() {
        onBackPressedDispatcher.addCallback(
            this,
            object : OnBackPressedCallback(true) {
                override fun handleOnBackPressed() {
                    if (customView != null) {
                        binding.controllerWebView.webChromeClient?.onHideCustomView()
                        return
                    }
                    finish()
                }
            },
        )
    }

    private fun loadTarget() {
        binding.errorOverlay.visibility = View.GONE
        binding.loadingSpinner.visibility = View.VISIBLE
        binding.controllerWebView.loadUrl(targetUrl)
    }

    private fun showErrorOverlay(message: String) {
        binding.loadingSpinner.visibility = View.GONE
        binding.errorDetails.text =
            "$message\n\nMake sure DigitalKeyboard.exe is open on your Windows laptop, both devices are on the same Wi-Fi/hotspot, and any VPN is paused."
        binding.errorOverlay.visibility = View.VISIBLE
    }

    override fun onDestroy() {
        filePathCallback?.onReceiveValue(null)
        filePathCallback = null
        binding.controllerWebView.apply {
            stopLoading()
            destroy()
        }
        super.onDestroy()
    }

    companion object {
        const val EXTRA_URL = "extra_url"
        const val EXTRA_NAME = "extra_name"
    }
}
