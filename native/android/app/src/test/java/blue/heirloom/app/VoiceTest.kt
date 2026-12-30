package blue.heirloom.app

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class VoiceTest {
    @Test fun aRecordingInMemoryReadsLikeAFile() {
        val all = byteArrayOf(1, 2, 3, 4, 5)
        val buffer = ByteArray(4)
        assertEquals(3, readAt(all, 2, buffer, 1, 3))
        assertArrayEquals(byteArrayOf(0, 3, 4, 5), buffer)
        assertEquals(1, readAt(all, 4, buffer, 0, 4)) // fewer left than asked for
        assertEquals(-1, readAt(all, 5, buffer, 0, 4)) // the end
    }
}
