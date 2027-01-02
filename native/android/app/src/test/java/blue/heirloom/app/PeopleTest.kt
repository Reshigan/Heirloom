package blue.heirloom.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PeopleTest {
    private val key = "A".repeat(43)
    private fun ask(token: String, name: String?, answeredAt: String? = null, outcome: String? = null, levels: List<Double>? = null) =
        MyAsk("id-$token", token, name?.let { key }, name?.let { "Q" }, name, answeredAt, "2026-03-01 10:00:00", 0, outcome = outcome, levels = levels)

    private fun line(vararg asks: MyAsk, rest: String? = null, marks: Set<String> = emptySet(), days: Long = 1) =
        standing(PersonAsks("Rose", asks.toList(), rest), marks, { days }, { "1 March" })

    @Test fun whoeverHasNewsComesFirstAndOneNameIsOnePerson() {
        val shaped = List(LEVELS) { 0.5 }
        val people = byPerson(
            listOf(ask("a", "Maya"), ask("b", "Rose", "2026-03-02 10:00:00"), ask("c", null), ask("d", " rose ", "2026-03-01 11:00:00", levels = shaped)),
            mapOf("maya" to Person(rest = QUIET)), setOf(mark("heard", "d")),
        )
        assertEquals(listOf("Rose", "Maya"), people.map { it.name })
        assertEquals(listOf("b", "d"), people[0].asks.map { it.token })
        assertEquals("d", people[0].latest.token) // the voice that has a shape stands for them
        assertEquals(QUIET, people[1].rest)
    }

    @Test fun onePersonAWeekAndTheOthersInPeace() {
        val ages = mapOf("Rose" to 8L, "Sam" to 30L, "Hard" to 40L, "Waiting" to 50L, "Died" to 60L, "Mei" to 5L)
        fun who(vararg names: String) = thisWeek(
            names.map { n -> PersonAsks(n, listOf(ask(n, n, if (n == "Waiting") null else "x").copy(createdAt = n)), if (n == "Died") DIED else null) },
            setOf(mark("hard", "Hard")), { ages.getValue(it) },
        )?.name
        assertEquals("Sam", who("Rose", "Sam", "Hard", "Waiting", "Died"))
        assertEquals(null, who("Rose", "Sam", "Mei"))
        val q = Questions(listOf(Relation("someone", "", emptyList(), listOf(Starter("a", "a2"), Starter("b", "b2")))), "neutral")
        assertEquals("a2", q.fresh(listOf("a"), null))
        assertEquals("a", q.fresh(listOf("my own words"), null))
        assertEquals("b", q.fresh(listOf("a2", "a"), null))
    }

    /** The same numbers as the web: voiceShape.test.ts. */
    @Test fun theWaterIsOnesOwn() {
        fun a(token: String, name: String, answered: Boolean = true) = ask(token, name, if (answered) "x" else null, levels = List(64) { (it % 16) / 15.0 })
        assertEquals(1800345815u, hash32("week-Rose"))
        assertEquals(MemoryWater(), memoryWater(listOf(a("t", "Rose", false))))
        val one = memoryWater(listOf(a("b", "Rose")))
        val two = memoryWater(listOf(a("c", "rose "), a("b", "Rose")))
        val c = one.currents[0]
        assertEquals(one.seedX, two.seedX, 0.0)
        assertEquals(c, two.currents[1])
        assertEquals(c.colour, two.currents[0].colour)
        assertEquals(c.colour, colourOfLink("b"))
        assertTrue(memoryWater(listOf(a("b", "Rose"))) { true }.currents[0].fresh)
        assertEquals(listOf("0.8184", "0.2541", "-0.9612", "0.6651"), listOf(c.x, c.y, c.swirl, breath(c, 10.0)).map { String.format(java.util.Locale.ROOT, "%.4f", it) })
    }

    /** The web's own worked examples (cloudflare/frontend/src/loom/dye.ts personDye): one person, one stripe colour, everywhere. */
    @Test fun aPersonsStripeIsTheWebsDye() {
        assertEquals(3506511, nameKey("Rose").hashCode())
        assertEquals(0xFF8A5578, personDye("Rose"))      // cochineal
        assertEquals(-988409067, nameKey(" Pieter").hashCode())
        assertEquals(0xFF4F8A8A, personDye(" Pieter"))   // woad: a negative hash takes its size
        assertEquals(0xFFC9941F, personDye("Maya"))      // weld
        assertEquals(0xFFD94F38, personDye("Søren Æ"))   // madder
        assertEquals(personDye("rose "), personDye("Rose"))
    }

    @Test fun oneLineSaysWhatIsTrue() {
        val answered = ask("a", "Rose", "2026-03-02 10:00:00")
        val heard = setOf(mark("heard", "a"))
        assertEquals("A new answer to hear", line(answered))
        assertEquals("1 answer", line(answered, marks = heard))
        assertEquals("Asked 1 March", line(ask("b", "Rose"), answered, marks = heard))
        assertEquals("No answer here yet", line(ask("b", "Rose"), days = 21))
        assertEquals("1 answer", line(ask("b", "Rose"), answered, marks = heard + mark("resting", "b")))
        assertEquals("No answers yet", line(ask("b", "Rose"), rest = QUIET))
        assertEquals("Would rather not answer the last one", line(ask("b", "Rose", outcome = "declined")))
        assertEquals("Took an answer back", line(ask("b", "Rose", outcome = "taken_back")))
        assertEquals("1 answer, kept", line(answered, rest = DIED)) // never "new", never waited for
        assertEquals("Kept here", line(ask("b", "Rose"), rest = DIED))
    }

    @Test fun whatLeavesByTheirOwnHand() {
        val share = Share("https://heirloom.blue/q/tok#$key", "Rose", "What makes you smile?")
        assertEquals(
            "Rose, it’s Maya. May I ask you something? “What makes you smile?” You can answer by voice from this link, whenever it suits you. If you are not sure this is from me, phone me first.",
            share.message("Maya"),
        )
        assertEquals(true, "I recorded myself asking it." in share.copy(spoken = true).message("Maya"))
        assertEquals("Rose, it’s Maya. I listened to your answer and left you a reply. Tap the link to hear it. https://heirloom.blue/q/tok?r=1#$key", share.told("Maya", "hear"))
        assertEquals("Rose answered: “What makes you smile?” Tap to listen. https://heirloom.blue/q/tok#$key", share.answer(spoken = true))
        assertEquals("Ask Rose another question?", reminderTitle("Rose"))
    }

    @Test fun aSavedRecordingIsNamedForWhatItReallyIs() {
        assertEquals("Rose What now.m4a", fileName(Save("Rose What now?", "audio/mp4")))
        assertEquals("Rose.webm", fileName(Save("Rose", "audio/webm;codecs=opus")))
        assertEquals("voice.ogg", fileName(Save("//", "audio/ogg")))
    }

    @Test fun aNameFromTheRightDoesNotTurnOurSentenceAround() {
        assertEquals("Rose", lead("Rose"))
        fun leftToRight(s: String) = java.text.Bidi(s, java.text.Bidi.DIRECTION_DEFAULT_LEFT_TO_RIGHT).baseIsLeftToRight()
        assertEquals(false, leftToRight("أمينة answered"))
        assertEquals(true, leftToRight("${lead("أمينة")} answered"))
    }
}
