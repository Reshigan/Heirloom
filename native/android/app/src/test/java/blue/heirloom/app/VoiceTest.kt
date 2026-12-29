package blue.heirloom.app

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class VoiceTest {
    @Test fun eachBarIsTheLoudestOfItsSliceAgainstTheLoudestOverall() {
        assertArrayEquals(floatArrayOf(0.5f, 1f), squash(listOf(0.1f, 0.2f, 0.4f, 0.3f), 2), 1e-6f)
    }

    @Test fun aShortRecordingStillFillsEveryBar() {
        assertArrayEquals(floatArrayOf(1f, 1f, 0.5f, 0.5f), squash(listOf(0.8f, 0.4f), 4), 1e-6f)
    }

    @Test fun silenceAndNothingAreFlat() {
        assertEquals(0f, squash(listOf(0f, 0f, 0f)).max(), 0f)
        assertEquals(BARS, squash(emptyList()).size)
    }

    @Test fun aRecordingInMemoryReadsLikeAFile() {
        val all = byteArrayOf(1, 2, 3, 4, 5)
        val buffer = ByteArray(4)
        assertEquals(3, readAt(all, 2, buffer, 1, 3))
        assertArrayEquals(byteArrayOf(0, 3, 4, 5), buffer)
        assertEquals(1, readAt(all, 4, buffer, 0, 4)) // fewer left than asked for
        assertEquals(-1, readAt(all, 5, buffer, 0, 4)) // the end
    }
}
