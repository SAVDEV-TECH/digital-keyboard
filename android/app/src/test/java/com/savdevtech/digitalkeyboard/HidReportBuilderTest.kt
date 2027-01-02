package com.savdevtech.digitalkeyboard

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class HidReportBuilderTest {

    @Test
    fun descriptorContainsAllThreeReportIds() {
        val desc = HidReportBuilder.HID_REPORT_DESCRIPTOR
        assertTrue(desc.size > 100)
        // Verify Report ID tags (0x85, id) exist for keyboard (1), mouse (2), and media (3)
        fun hasReportId(id: Int): Boolean {
            for (i in 0 until desc.size - 1) {
                if (desc[i] == 0x85.toByte() && desc[i + 1] == id.toByte()) return true
            }
            return false
        }
        assertTrue(hasReportId(HidReportBuilder.REPORT_ID_KEYBOARD))
        assertTrue(hasReportId(HidReportBuilder.REPORT_ID_MOUSE))
        assertTrue(hasReportId(HidReportBuilder.REPORT_ID_MEDIA))
    }

    @Test
    fun mapsAsciiCharactersAndModifiersCorrectly() {
        assertEquals(HidReportBuilder.MOD_NONE to 0x04, HidReportBuilder.charToHidKey('a'))
        assertEquals(HidReportBuilder.MOD_LEFT_SHIFT to 0x04, HidReportBuilder.charToHidKey('A'))
        assertEquals(HidReportBuilder.MOD_NONE to 0x1E, HidReportBuilder.charToHidKey('1'))
        assertEquals(HidReportBuilder.MOD_LEFT_SHIFT to 0x1E, HidReportBuilder.charToHidKey('!'))
        assertEquals(HidReportBuilder.MOD_NONE to 0x27, HidReportBuilder.charToHidKey('0'))
        assertEquals(HidReportBuilder.MOD_LEFT_SHIFT to 0x1F, HidReportBuilder.charToHidKey('@'))
        assertEquals(HidReportBuilder.MOD_NONE to HidReportBuilder.KEY_ENTER, HidReportBuilder.charToHidKey('\n'))
        assertEquals(HidReportBuilder.MOD_NONE to HidReportBuilder.KEY_SPACE, HidReportBuilder.charToHidKey(' '))
        assertNull(HidReportBuilder.charToHidKey('₦'))
    }

    @Test
    fun buildsKeyboardMouseAndMediaReportsWithClamping() {
        assertArrayEquals(
            byteArrayOf(0x01, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00, 0x00),
            HidReportBuilder.buildKeyboardReport(HidReportBuilder.MOD_LEFT_CTRL, HidReportBuilder.KEY_C),
        )
        assertArrayEquals(
            byteArrayOf(0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00),
            HidReportBuilder.buildEmptyKeyboardReport(),
        )
        assertArrayEquals(
            byteArrayOf(0x01, 127.toByte(), (-127).toByte(), 5.toByte()),
            HidReportBuilder.buildMouseReport(HidReportBuilder.MOUSE_LEFT, 500, -500, 5),
        )
        assertArrayEquals(
            byteArrayOf(0x08),
            HidReportBuilder.buildMediaReport(HidReportBuilder.MEDIA_VOL_UP),
        )
    }
}
