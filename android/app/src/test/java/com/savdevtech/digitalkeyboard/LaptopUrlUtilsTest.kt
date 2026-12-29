package com.savdevtech.digitalkeyboard

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LaptopUrlUtilsTest {

    @Test
    fun normalizesBareIpAndHttpUrls() {
        assertEquals("http://192.168.1.25:8765", LaptopUrlUtils.normalizeLaptopUrl("192.168.1.25"))
        assertEquals("http://192.168.1.25:8765", LaptopUrlUtils.normalizeLaptopUrl("192.168.1.25:8765"))
        assertEquals("http://192.168.1.25:8765", LaptopUrlUtils.normalizeLaptopUrl("http://192.168.1.25:8765/"))
        assertEquals("https://192.168.1.25:8766", LaptopUrlUtils.normalizeLaptopUrl("https://192.168.1.25:8766"))
    }

    @Test
    fun rejectsUnsafeOrMalformedSchemes() {
        assertNull(LaptopUrlUtils.normalizeLaptopUrl(""))
        assertNull(LaptopUrlUtils.normalizeLaptopUrl("javascript:alert(1)"))
        assertNull(LaptopUrlUtils.normalizeLaptopUrl("file:///etc/passwd"))
        assertNull(LaptopUrlUtils.normalizeLaptopUrl("http://192.168.1.25:8765 extra"))
    }

    @Test
    fun identifiesPrivateLanHostsAccurately() {
        assertTrue(LaptopUrlUtils.isPrivateLanHost("192.168.43.100"))
        assertTrue(LaptopUrlUtils.isPrivateLanHost("10.0.0.15"))
        assertTrue(LaptopUrlUtils.isPrivateLanHost("172.16.5.2"))
        assertTrue(LaptopUrlUtils.isPrivateLanHost("127.0.0.1"))
        assertTrue(LaptopUrlUtils.isPrivateLanHost("localhost"))
        assertFalse(LaptopUrlUtils.isPrivateLanHost("8.8.8.8"))
        assertFalse(LaptopUrlUtils.isPrivateLanHost("172.32.0.1"))
        assertFalse(LaptopUrlUtils.isPrivateLanHost("google.com"))
    }
}
