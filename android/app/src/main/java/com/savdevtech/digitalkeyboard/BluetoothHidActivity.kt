package com.savdevtech.digitalkeyboard

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothProfile
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.Editable
import android.text.TextWatcher
import android.view.MotionEvent
import android.view.View
import android.widget.LinearLayout
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.android.material.button.MaterialButton
import com.savdevtech.digitalkeyboard.databinding.ActivityBluetoothHidBinding
import kotlin.math.abs
import kotlin.math.hypot
import kotlin.math.roundToInt

class BluetoothHidActivity : AppCompatActivity() {

    private lateinit var binding: ActivityBluetoothHidBinding
    private var hidManager: BluetoothHidManager? = null

    private val speedOptions = floatArrayOf(1.0f, 1.6f, 2.4f)
    private var speedIndex = 1

    // Trackpad gesture state
    private var lastX = 0f
    private var lastY = 0f
    private var downX = 0f
    private var downY = 0f
    private var downTimeMs = 0L
    private var movedDistance = 0f
    private var maxPointers = 0
    private var twoFingerLastY = 0f
    private var scrollAccumulator = 0f

    // Live keyboard sentinel so Backspace works even on an empty field
    private var suppressTextWatcher = false
    private val sentinel = "\u200B"

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { grants ->
            val allGranted = grants.values.all { it }
            if (allGranted) {
                startBluetoothHid()
            } else {
                showError("Bluetooth permission is needed to connect as an offline Bluetooth keyboard & mouse.")
            }
        }

    private val enableBtLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) {
            startBluetoothHid()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityBluetoothHidBinding.inflate(layoutInflater)
        setContentView(binding.root)

        binding.btBackButton.setOnClickListener { finish() }
        binding.btToggleDevicesButton.setOnClickListener {
            val isVisible = binding.btDevicesCard.visibility == View.VISIBLE
            binding.btDevicesCard.visibility = if (isVisible) View.GONE else View.VISIBLE
            if (!isVisible) renderPairedDevices()
        }

        binding.btPairNewButton.setOnClickListener {
            runCatching { startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) }
        }
        binding.btDiscoverableButton.setOnClickListener {
            requestDiscoverable()
        }
        binding.btDisconnectButton.setOnClickListener {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                hidManager?.disconnect()
            }
        }

        setupTabs()
        setupTrackpad()
        setupKeyboard()
        setupMediaAndShortcuts()

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            showError("Offline Bluetooth Keyboard mode requires Android 9 or newer. You can still connect offline using Phone Hotspot or USB Tethering!")
            return
        }

        ensurePermissionsAndStart()
    }

    override fun onResume() {
        super.onResume()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && hasBluetoothPermissions()) {
            renderPairedDevices()
        }
    }

    override fun onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            hidManager?.close()
            hidManager = null
        }
        super.onDestroy()
    }

    private fun requiredPermissions(): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_ADVERTISE,
            )
        } else {
            emptyArray()
        }
    }

    private fun hasBluetoothPermissions(): Boolean {
        return requiredPermissions().all {
            ContextCompat.checkSelfPermission(this, it) == PackageManager.PERMISSION_GRANTED
        }
    }

    private fun ensurePermissionsAndStart() {
        val perms = requiredPermissions()
        if (perms.isNotEmpty() && !hasBluetoothPermissions()) {
            permissionLauncher.launch(perms)
        } else {
            startBluetoothHid()
        }
    }

    @SuppressLint("MissingPermission")
    private fun startBluetoothHid() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
        hideError()
        val existing = hidManager
        if (existing != null) {
            if (!existing.isBluetoothEnabled) {
                runCatching { enableBtLauncher.launch(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)) }
                return
            }
            renderPairedDevices()
            return
        }

        val manager = BluetoothHidManager(
            this,
            object : BluetoothHidManager.Listener {
                override fun onServiceReady(registered: Boolean) {
                    if (isFinishing || isDestroyed) return
                    if (registered) {
                        hideError()
                        renderPairedDevices()
                    }
                }

                override fun onConnectionStateChanged(device: BluetoothDevice?, state: Int) {
                    if (isFinishing || isDestroyed) return
                    val devName = runCatching { device?.name }.getOrNull()
                        ?.takeIf { it.isNotBlank() } ?: device?.address ?: "Device"
                    when (state) {
                        BluetoothProfile.STATE_CONNECTED -> {
                            binding.btStatusText.text = "Connected to $devName · Offline"
                            binding.btStatusText.setTextColor(getColor(R.color.emerald_primary))
                            binding.btDisconnectButton.visibility = View.VISIBLE
                            binding.btDevicesCard.visibility = View.GONE
                        }
                        BluetoothProfile.STATE_CONNECTING -> {
                            binding.btStatusText.text = "Connecting to $devName…"
                            binding.btStatusText.setTextColor(getColor(R.color.text_secondary))
                        }
                        else -> {
                            binding.btStatusText.text = "Not connected · Select a paired device"
                            binding.btStatusText.setTextColor(getColor(R.color.text_secondary))
                            binding.btDisconnectButton.visibility = View.GONE
                            binding.btDevicesCard.visibility = View.VISIBLE
                            renderPairedDevices()
                        }
                    }
                }

                override fun onError(message: String) {
                    if (!isFinishing && !isDestroyed) {
                        showError(message)
                    }
                }
            },
        )
        hidManager = manager
        if (!manager.isBluetoothSupported) {
            showError("This phone does not have Bluetooth hardware.")
            return
        }
        if (!manager.isBluetoothEnabled) {
            showError("Bluetooth is turned off. Enable Bluetooth to connect offline.")
            runCatching { enableBtLauncher.launch(Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE)) }
            return
        }
        manager.start()
        renderPairedDevices()
    }

    @SuppressLint("MissingPermission")
    private fun requestDiscoverable() {
        if (!hasBluetoothPermissions()) {
            ensurePermissionsAndStart()
            return
        }
        val intent = Intent(BluetoothAdapter.ACTION_REQUEST_DISCOVERABLE).apply {
            putExtra(BluetoothAdapter.EXTRA_DISCOVERABLE_DURATION, 120)
        }
        runCatching { startActivity(intent) }
    }

    @SuppressLint("MissingPermission")
    private fun renderPairedDevices() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
        val manager = hidManager ?: return
        val devices = manager.getPairedDevices()
        binding.btPairedDevicesContainer.removeAllViews()
        binding.btEmptyDevicesText.visibility = if (devices.isEmpty()) View.VISIBLE else View.GONE

        for (device in devices) {
            val label = runCatching { device.name }.getOrNull()?.takeIf { it.isNotBlank() }
                ?: device.address
            val btn = MaterialButton(this).apply {
                text = "Connect · $label"
                isAllCaps = false
                setTextColor(getColor(R.color.text_primary))
                setBackgroundColor(getColor(R.color.surface_elevated))
                cornerRadius = (10 * resources.displayMetrics.density).roundToInt()
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = (6 * resources.displayMetrics.density).roundToInt()
                }
                setOnClickListener {
                    hideError()
                    binding.btStatusText.text = "Connecting to $label…"
                    val ok = manager.connect(device)
                    if (!ok) {
                        showError(
                            "Could not connect to $label. Make sure Bluetooth is ON on your laptop and both devices are paired."
                        )
                    }
                }
            }
            binding.btPairedDevicesContainer.addView(btn)
        }
    }

    private fun setupTabs() {
        fun selectTab(index: Int) {
            binding.panelBtTrackpad.visibility = if (index == 0) View.VISIBLE else View.GONE
            binding.panelBtKeyboard.visibility = if (index == 1) View.VISIBLE else View.GONE
            binding.panelBtMedia.visibility = if (index == 2) View.VISIBLE else View.GONE

            val tabs = listOf(binding.tabBtTrackpad, binding.tabBtKeyboard, binding.tabBtMedia)
            tabs.forEachIndexed { idx, btn ->
                val active = idx == index
                btn.setBackgroundColor(
                    getColor(if (active) R.color.emerald_primary else R.color.surface_card)
                )
                btn.setTextColor(
                    if (active) 0xFFFFFFFF.toInt() else getColor(R.color.text_secondary)
                )
            }
        }
        binding.tabBtTrackpad.setOnClickListener { selectTab(0) }
        binding.tabBtKeyboard.setOnClickListener { selectTab(1) }
        binding.tabBtMedia.setOnClickListener { selectTab(2) }
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun setupTrackpad() {
        binding.btLeftClickButton.setOnClickListener {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                hidManager?.sendMouseClick(HidReportBuilder.MOUSE_LEFT)
            }
        }
        binding.btRightClickButton.setOnClickListener {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                hidManager?.sendMouseClick(HidReportBuilder.MOUSE_RIGHT)
            }
        }
        binding.btSpeedButton.setOnClickListener {
            speedIndex = (speedIndex + 1) % speedOptions.size
            binding.btSpeedButton.text = "${speedOptions[speedIndex]}×"
        }

        binding.btTrackpadSurface.setOnTouchListener { _, event ->
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return@setOnTouchListener true
            val manager = hidManager ?: return@setOnTouchListener true

            when (event.actionMasked) {
                MotionEvent.ACTION_DOWN -> {
                    lastX = event.x
                    lastY = event.y
                    downX = event.x
                    downY = event.y
                    downTimeMs = System.currentTimeMillis()
                    movedDistance = 0f
                    maxPointers = 1
                    scrollAccumulator = 0f
                }
                MotionEvent.ACTION_POINTER_DOWN -> {
                    maxPointers = maxOf(maxPointers, event.pointerCount)
                    if (event.pointerCount >= 2) {
                        twoFingerLastY = (event.getY(0) + event.getY(1)) / 2f
                        scrollAccumulator = 0f
                    }
                }
                MotionEvent.ACTION_MOVE -> {
                    if (event.pointerCount >= 2) {
                        maxPointers = maxOf(maxPointers, event.pointerCount)
                        val avgY = (event.getY(0) + event.getY(1)) / 2f
                        val dy = avgY - twoFingerLastY
                        twoFingerLastY = avgY
                        movedDistance += abs(dy)
                        scrollAccumulator += dy
                        val steps = (scrollAccumulator / 24f).toInt()
                        if (steps != 0) {
                            scrollAccumulator -= steps * 24f
                            manager.sendMouseMove(0, 0, wheel = -steps.coerceIn(-12, 12))
                        }
                    } else if (maxPointers == 1) {
                        val mult = speedOptions[speedIndex]
                        val dx = ((event.x - lastX) * mult).roundToInt()
                        val dy = ((event.y - lastY) * mult).roundToInt()
                        movedDistance += hypot(event.x - lastX, event.y - lastY)
                        lastX = event.x
                        lastY = event.y
                        if (dx != 0 || dy != 0) {
                            manager.sendMouseMove(dx, dy)
                        }
                    }
                }
                MotionEvent.ACTION_UP -> {
                    val elapsed = System.currentTimeMillis() - downTimeMs
                    if (elapsed < 220 && movedDistance < 18f) {
                        if (maxPointers >= 2) {
                            manager.sendMouseClick(HidReportBuilder.MOUSE_RIGHT)
                        } else {
                            manager.sendMouseClick(HidReportBuilder.MOUSE_LEFT)
                        }
                    }
                }
            }
            true
        }
    }

    private fun setupKeyboard() {
        suppressTextWatcher = true
        binding.btLiveInput.setText(sentinel)
        binding.btLiveInput.setSelection(sentinel.length)
        suppressTextWatcher = false

        binding.btLiveInput.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
            override fun afterTextChanged(s: Editable?) {
                if (suppressTextWatcher || Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return
                val manager = hidManager ?: return
                val raw = s?.toString().orEmpty()

                if (raw.isEmpty()) {
                    // User tapped backspace on the sentinel character -> send Backspace over Bluetooth!
                    manager.sendKeyTap(HidReportBuilder.KEY_BACKSPACE)
                } else {
                    val typed = raw.removePrefix(sentinel)
                    if (typed.isNotEmpty()) {
                        manager.sendText(typed)
                    }
                }

                // Reset buffer back to sentinel so every character & backspace streams immediately
                suppressTextWatcher = true
                binding.btLiveInput.setText(sentinel)
                binding.btLiveInput.setSelection(sentinel.length)
                suppressTextWatcher = false
            }
        })

        fun bindKey(btn: View, keyCode: Int, mod: Int = HidReportBuilder.MOD_NONE) {
            btn.setOnClickListener {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    hidManager?.sendKeyTap(keyCode, mod)
                }
            }
        }

        bindKey(binding.btKeyEsc, HidReportBuilder.KEY_ESC)
        bindKey(binding.btKeyTab, HidReportBuilder.KEY_TAB)
        bindKey(binding.btKeyWin, HidReportBuilder.KEY_NONE, HidReportBuilder.MOD_LEFT_GUI)
        bindKey(binding.btKeyBackspace, HidReportBuilder.KEY_BACKSPACE)
        bindKey(binding.btKeyEnter, HidReportBuilder.KEY_ENTER)
        bindKey(binding.btKeyLeft, HidReportBuilder.KEY_LEFT)
        bindKey(binding.btKeyDown, HidReportBuilder.KEY_DOWN)
        bindKey(binding.btKeyUp, HidReportBuilder.KEY_UP)
        bindKey(binding.btKeyRight, HidReportBuilder.KEY_RIGHT)
    }

    private fun setupMediaAndShortcuts() {
        fun bindMedia(btn: View, usage: Int) {
            btn.setOnClickListener {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    hidManager?.sendMediaTap(usage)
                }
            }
        }
        fun bindShortcut(btn: View, mod: Int, keyCode: Int) {
            btn.setOnClickListener {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    hidManager?.sendKeyTap(keyCode, mod)
                }
            }
        }

        bindMedia(binding.btVolDown, HidReportBuilder.MEDIA_VOL_DOWN)
        bindMedia(binding.btMute, HidReportBuilder.MEDIA_MUTE)
        bindMedia(binding.btVolUp, HidReportBuilder.MEDIA_VOL_UP)
        bindMedia(binding.btPrevTrack, HidReportBuilder.MEDIA_PREV)
        bindMedia(binding.btPlayPause, HidReportBuilder.MEDIA_PLAY_PAUSE)
        bindMedia(binding.btNextTrack, HidReportBuilder.MEDIA_NEXT)

        bindShortcut(binding.btShortcutCopy, HidReportBuilder.MOD_LEFT_CTRL, HidReportBuilder.KEY_C)
        bindShortcut(binding.btShortcutPaste, HidReportBuilder.MOD_LEFT_CTRL, HidReportBuilder.KEY_V)
        bindShortcut(binding.btShortcutUndo, HidReportBuilder.MOD_LEFT_CTRL, HidReportBuilder.KEY_Z)
        bindShortcut(binding.btShortcutAltTab, HidReportBuilder.MOD_LEFT_ALT, HidReportBuilder.KEY_TAB)
        bindShortcut(binding.btShortcutDesktop, HidReportBuilder.MOD_LEFT_GUI, HidReportBuilder.KEY_D)
        bindShortcut(binding.btShortcutLock, HidReportBuilder.MOD_LEFT_GUI, HidReportBuilder.KEY_L)
    }

    private fun showError(message: String) {
        binding.btErrorBanner.text = message
        binding.btErrorBanner.visibility = View.VISIBLE
    }

    private fun hideError() {
        binding.btErrorBanner.visibility = View.GONE
    }
}
