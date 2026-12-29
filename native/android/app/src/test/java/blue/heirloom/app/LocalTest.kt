package blue.heirloom.app

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LocalTest {
    private val key = "A".repeat(43)
    private fun ask(id: String, answeredAt: String?, key: String? = this.key) =
        MyAsk(id, "tok", key, key?.let { "Q" }, key?.let { "Gogo" }, answeredAt, "2026-03-01 10:00:00", 0)

    private fun sent(today: String) = sentDay("2026-03-02 10:00:00", LocalDate.parse(today), ZoneOffset.UTC, Locale.UK)

    @Test fun theDayAQuestionWasSent() {
        assertEquals("today", sent("2026-03-02"))
        assertEquals("yesterday", sent("2026-03-03"))
        assertEquals("on Monday", sent("2026-03-05"))
        assertEquals("on Monday", sent("2026-03-08"))
        assertEquals("on 2 March 2026", sent("2026-03-09"))
        assertEquals("on not a date", sentDay("not a date"))
    }

    @Test fun sendAgainOnlyAfterThreeDays() {
        val asked = "2026-03-01 10:00:00"
        assertFalse(sendAgainDue(asked, Instant.parse("2026-03-04T09:59:59Z")))
        assertTrue(sendAgainDue(asked, Instant.parse("2026-03-04T10:00:00Z")))
        assertFalse(sendAgainDue("not a date"))
    }

    @Test fun theNewestUnheardAnswerLeads() {
        val asks = listOf(
            ask("waiting", null),
            ask("old", "2026-03-02 10:00:00"),
            ask("new", "2026-03-05 10:00:00"),
            ask("locked", "2026-03-09 10:00:00", key = null), // this device cannot open it
        )
        assertEquals("new", firstUnheard(asks, emptySet())?.id)
        assertEquals("old", firstUnheard(asks, setOf("new"))?.id)
        assertNull(firstUnheard(asks, setOf("new", "old")))
    }

    @Test fun whatIsPassedOnToTheFamily() {
        val share = ask("a", "2026-03-02 10:00:00").share!!
        assertEquals("Listen to Gogo: Q https://heirloom.blue/q/tok#$key", share.family)
        assertEquals("Ask Gogo another question?", reminderTitle("Gogo"))
    }
}
