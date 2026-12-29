package blue.heirloom.app

import java.nio.ShortBuffer
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TranscriptTest {
    private fun fold(rate: Int, channels: Int, vararg runs: ShortArray) =
        Pcm16k().apply { runs.forEach { add(ShortBuffer.wrap(it), rate, channels) } }.samples()

    @Test fun wordsAreCutByUtf16UnitsAndNeverThroughACharacter() {
        assertEquals("abc", capWords("  abc \n"))
        assertEquals(MAX_TRANSCRIPT, capWords("a".repeat(MAX_TRANSCRIPT + 5)).length)
        assertEquals("ab", capWords("abcd", 2))
        // An emoji is two units: one that straddles the limit goes whole.
        assertEquals("ab", capWords("ab\uD83D\uDE00", 3))
        assertEquals("ab\uD83D\uDE00", capWords("ab\uD83D\uDE00", 4))
        assertEquals("a", capWords("a   b", 3))
    }

    @Test fun fortyEightKilohertzIsAveragedInThrees() {
        assertArrayEquals(shortArrayOf(20, 50), fold(48_000, 1, shortArrayOf(10, 20, 30, 40, 50, 60)))
    }

    @Test fun eightKilohertzIsDoubled() {
        assertArrayEquals(shortArrayOf(7, 7, -9, -9), fold(8_000, 1, shortArrayOf(7, -9)))
    }

    @Test fun stereoIsMixedToOne() {
        assertArrayEquals(shortArrayOf(15, -5), fold(16_000, 2, shortArrayOf(10, 20, -30, 20)))
    }

    @Test fun runsJoinWithoutLosingOrAddingSamples() {
        val all = ShortArray(44_100) { (it % 200).toShort() }
        val whole = fold(44_100, 1, all)
        assertEquals(RATE, whole.size) // one second in, one second out
        assertArrayEquals(whole, fold(44_100, 1, all.copyOfRange(0, 1001), all.copyOfRange(1001, 30_000), all.copyOfRange(30_000, 44_100)))
    }

    @Test fun aRecordingLongerThanAMinuteGrows() {
        assertEquals(RATE * 61, fold(8_000, 1, ShortArray(8_000 * 61)).size)
    }

    @Test fun theLanguagePackIsTheDevicesOwnOrOneOfTheSameLanguage() {
        assertEquals("en-ZA", packFor("en-ZA", listOf("en-US", "en-ZA")))
        assertEquals("en-US", packFor("en-ZA", listOf("fr-FR", "en-US")))
        assertNull(packFor("zu-ZA", listOf("en-US", "fr-FR")))
        assertNull(packFor("en-ZA", emptyList()))
    }
}
