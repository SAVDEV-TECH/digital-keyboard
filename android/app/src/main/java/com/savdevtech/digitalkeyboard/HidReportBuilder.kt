package com.savdevtech.digitalkeyboard

/**
 * Pure-Kotlin USB HID 1.11 composite descriptor & report builder for offline
 * Bluetooth Keyboard (Report ID 1), Mouse + Scroll (Report ID 2), and Media Control (Report ID 3).
 */
object HidReportBuilder {

    const val REPORT_ID_KEYBOARD = 1
    const val REPORT_ID_MOUSE = 2
    const val REPORT_ID_MEDIA = 3

    // Keyboard modifier bitmask constants
    const val MOD_NONE = 0x00
    const val MOD_LEFT_CTRL = 0x01
    const val MOD_LEFT_SHIFT = 0x02
    const val MOD_LEFT_ALT = 0x04
    const val MOD_LEFT_GUI = 0x08 // Windows / Command key

    // Common USB HID Keyboard Usage IDs (Usage Page 0x07)
    const val KEY_NONE = 0x00
    const val KEY_A = 0x04
    const val KEY_C = 0x06
    const val KEY_D = 0x07
    const val KEY_L = 0x0F
    const val KEY_V = 0x19
    const val KEY_Z = 0x1D
    const val KEY_ENTER = 0x28
    const val KEY_ESC = 0x29
    const val KEY_BACKSPACE = 0x2A
    const val KEY_TAB = 0x2B
    const val KEY_SPACE = 0x2C
    const val KEY_DELETE = 0x4C
    const val KEY_RIGHT = 0x4F
    const val KEY_LEFT = 0x50
    const val KEY_DOWN = 0x51
    const val KEY_UP = 0x52

    // Mouse button bitmask constants
    const val MOUSE_NONE = 0x00
    const val MOUSE_LEFT = 0x01
    const val MOUSE_RIGHT = 0x02
    const val MOUSE_MIDDLE = 0x04

    // Consumer media control bitmask constants (Report ID 3)
    const val MEDIA_NONE = 0x00
    const val MEDIA_PLAY_PAUSE = 0x01
    const val MEDIA_NEXT = 0x02
    const val MEDIA_PREV = 0x04
    const val MEDIA_VOL_UP = 0x08
    const val MEDIA_VOL_DOWN = 0x10
    const val MEDIA_MUTE = 0x20

    /**
     * Composite USB HID Report Descriptor:
     * - Report ID 1: Standard Keyboard (8 bytes: modifier, reserved, 6 keycodes)
     * - Report ID 2: Relative Mouse + Vertical Wheel (4 bytes: buttons, dx, dy, wheel)
     * - Report ID 3: Consumer Media Control (1 byte: 6 media bits + 2 padding bits)
     */
    val HID_REPORT_DESCRIPTOR: ByteArray = intArrayOf(
        // ---- Keyboard (Report ID 1) ----
        0x05, 0x01,       // Usage Page (Generic Desktop)
        0x09, 0x06,       // Usage (Keyboard)
        0xA1, 0x01,       // Collection (Application)
        0x85, REPORT_ID_KEYBOARD,
        0x05, 0x07,       //   Usage Page (Keyboard/Keypad)
        0x19, 0xE0,       //   Usage Minimum (Left Control)
        0x29, 0xE7,       //   Usage Maximum (Right GUI)
        0x15, 0x00,       //   Logical Minimum (0)
        0x25, 0x01,       //   Logical Maximum (1)
        0x75, 0x01,       //   Report Size (1)
        0x95, 0x08,       //   Report Count (8)
        0x81, 0x02,       //   Input (Data, Variable, Absolute) - modifier byte
        0x95, 0x01,       //   Report Count (1)
        0x75, 0x08,       //   Report Size (8)
        0x81, 0x01,       //   Input (Constant) - reserved byte
        0x95, 0x06,       //   Report Count (6)
        0x75, 0x08,       //   Report Size (8)
        0x15, 0x00,       //   Logical Minimum (0)
        0x25, 0x65,       //   Logical Maximum (101)
        0x05, 0x07,       //   Usage Page (Keyboard/Keypad)
        0x19, 0x00,       //   Usage Minimum (0)
        0x29, 0x65,       //   Usage Maximum (101)
        0x81, 0x00,       //   Input (Data, Array) - 6 keycodes
        0xC0,             // End Collection

        // ---- Mouse + Scroll Wheel (Report ID 2) ----
        0x05, 0x01,       // Usage Page (Generic Desktop)
        0x09, 0x02,       // Usage (Mouse)
        0xA1, 0x01,       // Collection (Application)
        0x85, REPORT_ID_MOUSE,
        0x09, 0x01,       //   Usage (Pointer)
        0xA1, 0x00,       //   Collection (Physical)
        0x05, 0x09,       //     Usage Page (Button)
        0x19, 0x01,       //     Usage Minimum (Button 1)
        0x29, 0x03,       //     Usage Maximum (Button 3)
        0x15, 0x00,       //     Logical Minimum (0)
        0x25, 0x01,       //     Logical Maximum (1)
        0x95, 0x03,       //     Report Count (3)
        0x75, 0x01,       //     Report Size (1)
        0x81, 0x02,       //     Input (Data, Variable, Absolute) - 3 buttons
        0x95, 0x01,       //     Report Count (1)
        0x75, 0x05,       //     Report Size (5)
        0x81, 0x01,       //     Input (Constant) - 5 padding bits
        0x05, 0x01,       //     Usage Page (Generic Desktop)
        0x09, 0x30,       //     Usage (X)
        0x09, 0x31,       //     Usage (Y)
        0x09, 0x38,       //     Usage (Wheel)
        0x15, 0x81,       //     Logical Minimum (-127)
        0x25, 0x7F,       //     Logical Maximum (127)
        0x75, 0x08,       //     Report Size (8)
        0x95, 0x03,       //     Report Count (3)
        0x81, 0x06,       //     Input (Data, Variable, Relative) - X, Y, Wheel
        0xC0,             //   End Collection (Physical)
        0xC0,             // End Collection (Application)

        // ---- Consumer Media Control (Report ID 3) ----
        0x05, 0x0C,       // Usage Page (Consumer)
        0x09, 0x01,       // Usage (Consumer Control)
        0xA1, 0x01,       // Collection (Application)
        0x85, REPORT_ID_MEDIA,
        0x15, 0x00,       //   Logical Minimum (0)
        0x25, 0x01,       //   Logical Maximum (1)
        0x75, 0x01,       //   Report Size (1)
        0x95, 0x06,       //   Report Count (6)
        0x09, 0xCD,       //   Usage (Play/Pause)
        0x09, 0xB5,       //   Usage (Scan Next Track)
        0x09, 0xB6,       //   Usage (Scan Previous Track)
        0x09, 0xE9,       //   Usage (Volume Increment)
        0x09, 0xEA,       //   Usage (Volume Decrement)
        0x09, 0xE2,       //   Usage (Mute)
        0x81, 0x02,       //   Input (Data, Variable, Absolute)
        0x75, 0x02,       //   Report Size (2)
        0x95, 0x01,       //   Report Count (1)
        0x81, 0x01,       //   Input (Constant) - 2 padding bits
        0xC0,             // End Collection
    ).map { it.toByte() }.toByteArray()

    /**
     * Maps a US-QWERTY ASCII character (or newline/tab) to `(modifierByte, hidUsageId)`.
     * Returns null for characters outside standard ASCII HID keycodes.
     */
    fun charToHidKey(ch: Char): Pair<Int, Int>? = when (ch) {
        in 'a'..'z' -> MOD_NONE to (0x04 + (ch - 'a'))
        in 'A'..'Z' -> MOD_LEFT_SHIFT to (0x04 + (ch - 'A'))
        in '1'..'9' -> MOD_NONE to (0x1E + (ch - '1'))
        '0' -> MOD_NONE to 0x27
        '\n', '\r' -> MOD_NONE to KEY_ENTER
        '\t' -> MOD_NONE to KEY_TAB
        ' ' -> MOD_NONE to KEY_SPACE
        '-' -> MOD_NONE to 0x2D
        '_' -> MOD_LEFT_SHIFT to 0x2D
        '=' -> MOD_NONE to 0x2E
        '+' -> MOD_LEFT_SHIFT to 0x2E
        '[' -> MOD_NONE to 0x2F
        '{' -> MOD_LEFT_SHIFT to 0x2F
        ']' -> MOD_NONE to 0x30
        '}' -> MOD_LEFT_SHIFT to 0x30
        '\\' -> MOD_NONE to 0x31
        '|' -> MOD_LEFT_SHIFT to 0x31
        ';' -> MOD_NONE to 0x33
        ':' -> MOD_LEFT_SHIFT to 0x33
        '\'' -> MOD_NONE to 0x34
        '"' -> MOD_LEFT_SHIFT to 0x34
        '`' -> MOD_NONE to 0x35
        '~' -> MOD_LEFT_SHIFT to 0x35
        ',' -> MOD_NONE to 0x36
        '<' -> MOD_LEFT_SHIFT to 0x36
        '.' -> MOD_NONE to 0x37
        '>' -> MOD_LEFT_SHIFT to 0x37
        '/' -> MOD_NONE to 0x38
        '?' -> MOD_LEFT_SHIFT to 0x38
        '!' -> MOD_LEFT_SHIFT to 0x1E
        '@' -> MOD_LEFT_SHIFT to 0x1F
        '#' -> MOD_LEFT_SHIFT to 0x20
        '$' -> MOD_LEFT_SHIFT to 0x21
        '%' -> MOD_LEFT_SHIFT to 0x22
        '^' -> MOD_LEFT_SHIFT to 0x23
        '&' -> MOD_LEFT_SHIFT to 0x24
        '*' -> MOD_LEFT_SHIFT to 0x25
        '(' -> MOD_LEFT_SHIFT to 0x26
        ')' -> MOD_LEFT_SHIFT to 0x27
        else -> null
    }

    fun buildKeyboardReport(modifier: Int, keyCode: Int): ByteArray = byteArrayOf(
        (modifier and 0xFF).toByte(),
        0x00,
        (keyCode and 0xFF).toByte(),
        0x00,
        0x00,
        0x00,
        0x00,
        0x00,
    )

    fun buildEmptyKeyboardReport(): ByteArray = buildKeyboardReport(MOD_NONE, KEY_NONE)

    fun buildMouseReport(buttons: Int, dx: Int, dy: Int, wheel: Int = 0): ByteArray = byteArrayOf(
        (buttons and 0x07).toByte(),
        dx.coerceIn(-127, 127).toByte(),
        dy.coerceIn(-127, 127).toByte(),
        wheel.coerceIn(-127, 127).toByte(),
    )

    fun buildMediaReport(usageMask: Int): ByteArray = byteArrayOf(
        (usageMask and 0x3F).toByte(),
    )
}
