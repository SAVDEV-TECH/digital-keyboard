package com.savdevtech.digitalkeyboard

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothHidDevice
import android.bluetooth.BluetoothHidDeviceAppSdpSettings
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi
import java.util.concurrent.Executors

/**
 * Manages the Android Bluetooth HID Device profile (Android 9+ / API 28+) so the phone
 * acts directly as a standard offline wireless Bluetooth Keyboard + Mouse + Media Remote.
 */
@RequiresApi(Build.VERSION_CODES.P)
@SuppressLint("MissingPermission")
class BluetoothHidManager(
    private val context: Context,
    private val listener: Listener,
) {
    interface Listener {
        fun onServiceReady(registered: Boolean)
        fun onConnectionStateChanged(device: BluetoothDevice?, state: Int)
        fun onError(message: String)
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val sendExecutor = Executors.newSingleThreadExecutor()

    private val bluetoothAdapter: BluetoothAdapter? =
        (context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager)?.adapter

    private var hidDevice: BluetoothHidDevice? = null
    private var appRegistered = false
    @Volatile
    private var connectedHost: BluetoothDevice? = null

    val isBluetoothSupported: Boolean
        get() = bluetoothAdapter != null

    val isBluetoothEnabled: Boolean
        get() = bluetoothAdapter?.isEnabled == true

    val isConnected: Boolean
        get() = connectedHost != null && hidDevice != null

    val connectedDeviceName: String?
        get() = connectedHost?.let { dev ->
            runCatching { dev.name }.getOrNull()?.takeIf { it.isNotBlank() } ?: dev.address
        }

    fun getPairedDevices(): List<BluetoothDevice> {
        val adapter = bluetoothAdapter ?: return emptyList()
        if (!adapter.isEnabled) return emptyList()
        return runCatching {
            adapter.bondedDevices
                ?.sortedBy { (it.name ?: it.address).lowercase() }
                ?: emptyList()
        }.getOrDefault(emptyList())
    }

    private val hidCallback = object : BluetoothHidDevice.Callback() {
        override fun onAppStatusChanged(pluggedDevice: BluetoothDevice?, registered: Boolean) {
            appRegistered = registered
            mainHandler.post { listener.onServiceReady(registered) }
            if (registered && pluggedDevice != null) {
                connectedHost = pluggedDevice
                mainHandler.post {
                    listener.onConnectionStateChanged(
                        pluggedDevice,
                        BluetoothProfile.STATE_CONNECTED,
                    )
                }
            }
        }

        override fun onConnectionStateChanged(device: BluetoothDevice?, state: Int) {
            connectedHost = if (state == BluetoothProfile.STATE_CONNECTED) device else {
                if (connectedHost?.address == device?.address) null else connectedHost
            }
            mainHandler.post { listener.onConnectionStateChanged(device, state) }
        }
    }

    private val profileListener = object : BluetoothProfile.ServiceListener {
        override fun onServiceConnected(profile: Int, proxy: BluetoothProfile?) {
            if (profile != BluetoothProfile.HID_DEVICE) return
            val device = proxy as? BluetoothHidDevice ?: return
            hidDevice = device
            registerHidApp(device)
        }

        override fun onServiceDisconnected(profile: Int) {
            if (profile != BluetoothProfile.HID_DEVICE) return
            hidDevice = null
            appRegistered = false
            connectedHost = null
            mainHandler.post {
                listener.onConnectionStateChanged(null, BluetoothProfile.STATE_DISCONNECTED)
                listener.onServiceReady(false)
            }
        }
    }

    fun start() {
        val adapter = bluetoothAdapter
        if (adapter == null) {
            listener.onError("This device does not support Bluetooth.")
            return
        }
        if (!adapter.isEnabled) {
            listener.onError("Turn on Bluetooth to use offline Bluetooth Keyboard & Mouse mode.")
            return
        }
        val ok = adapter.getProfileProxy(context, profileListener, BluetoothProfile.HID_DEVICE)
        if (!ok) {
            listener.onError("Bluetooth HID Keyboard profile is not available on this phone.")
        }
    }

    private fun registerHidApp(device: BluetoothHidDevice) {
        val sdp = BluetoothHidDeviceAppSdpSettings(
            "Digital Keyboard",
            "Offline Wireless Keyboard & Mouse",
            "SAVDEV-TECH",
            BluetoothHidDevice.SUBCLASS1_COMBO,
            HidReportBuilder.HID_REPORT_DESCRIPTOR,
        )
        val ok = runCatching {
            device.registerApp(sdp, null, null, sendExecutor, hidCallback)
        }.getOrDefault(false)
        if (!ok) {
            mainHandler.post {
                listener.onError("Could not register Bluetooth Keyboard profile. Try toggling Bluetooth off and on.")
            }
        }
    }

    fun connect(device: BluetoothDevice): Boolean {
        val hid = hidDevice ?: return false
        if (!appRegistered) return false
        return runCatching { hid.connect(device) }.getOrDefault(false)
    }

    fun disconnect() {
        val hid = hidDevice ?: return
        val host = connectedHost ?: return
        runCatching { hid.disconnect(host) }
        connectedHost = null
    }

    fun sendKeyTap(keyCode: Int, modifier: Int = HidReportBuilder.MOD_NONE) {
        if (keyCode == HidReportBuilder.KEY_NONE && modifier == HidReportBuilder.MOD_NONE) return
        sendExecutor.execute {
            val hid = hidDevice ?: return@execute
            val host = connectedHost ?: return@execute
            runCatching {
                hid.sendReport(
                    host,
                    HidReportBuilder.REPORT_ID_KEYBOARD,
                    HidReportBuilder.buildKeyboardReport(modifier, keyCode),
                )
                Thread.sleep(16)
                hid.sendReport(
                    host,
                    HidReportBuilder.REPORT_ID_KEYBOARD,
                    HidReportBuilder.buildEmptyKeyboardReport(),
                )
                Thread.sleep(10)
            }
        }
    }

    fun sendText(text: String) {
        if (text.isEmpty()) return
        sendExecutor.execute {
            val hid = hidDevice ?: return@execute
            val host = connectedHost ?: return@execute
            for (ch in text) {
                val mapped = HidReportBuilder.charToHidKey(ch) ?: continue
                runCatching {
                    hid.sendReport(
                        host,
                        HidReportBuilder.REPORT_ID_KEYBOARD,
                        HidReportBuilder.buildKeyboardReport(mapped.first, mapped.second),
                    )
                    Thread.sleep(14)
                    hid.sendReport(
                        host,
                        HidReportBuilder.REPORT_ID_KEYBOARD,
                        HidReportBuilder.buildEmptyKeyboardReport(),
                    )
                    Thread.sleep(10)
                }
            }
        }
    }

    fun sendMouseMove(dx: Int, dy: Int, buttons: Int = HidReportBuilder.MOUSE_NONE, wheel: Int = 0) {
        if (dx == 0 && dy == 0 && wheel == 0 && buttons == HidReportBuilder.MOUSE_NONE) return
        sendExecutor.execute {
            val hid = hidDevice ?: return@execute
            val host = connectedHost ?: return@execute
            runCatching {
                hid.sendReport(
                    host,
                    HidReportBuilder.REPORT_ID_MOUSE,
                    HidReportBuilder.buildMouseReport(buttons, dx, dy, wheel),
                )
            }
        }
    }

    fun sendMouseClick(buttonMask: Int) {
        sendExecutor.execute {
            val hid = hidDevice ?: return@execute
            val host = connectedHost ?: return@execute
            runCatching {
                hid.sendReport(
                    host,
                    HidReportBuilder.REPORT_ID_MOUSE,
                    HidReportBuilder.buildMouseReport(buttonMask, 0, 0, 0),
                )
                Thread.sleep(24)
                hid.sendReport(
                    host,
                    HidReportBuilder.REPORT_ID_MOUSE,
                    HidReportBuilder.buildMouseReport(HidReportBuilder.MOUSE_NONE, 0, 0, 0),
                )
            }
        }
    }

    fun sendMediaTap(usageMask: Int) {
        sendExecutor.execute {
            val hid = hidDevice ?: return@execute
            val host = connectedHost ?: return@execute
            runCatching {
                hid.sendReport(
                    host,
                    HidReportBuilder.REPORT_ID_MEDIA,
                    HidReportBuilder.buildMediaReport(usageMask),
                )
                Thread.sleep(24)
                hid.sendReport(
                    host,
                    HidReportBuilder.REPORT_ID_MEDIA,
                    HidReportBuilder.buildMediaReport(HidReportBuilder.MEDIA_NONE),
                )
            }
        }
    }

    fun close() {
        val hid = hidDevice
        if (hid != null) {
            runCatching {
                connectedHost?.let { hid.disconnect(it) }
                if (appRegistered) {
                    hid.unregisterApp()
                }
                bluetoothAdapter?.closeProfileProxy(BluetoothProfile.HID_DEVICE, hid)
            }
        }
        hidDevice = null
        appRegistered = false
        connectedHost = null
        sendExecutor.shutdownNow()
    }
}
