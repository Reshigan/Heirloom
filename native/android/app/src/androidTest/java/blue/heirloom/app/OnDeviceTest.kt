package blue.heirloom.app

import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Needs a device for its JSON and its assets, and no server. */
class OnDeviceTest {
    private val questions = Questions.of(InstrumentationRegistry.getInstrumentation().targetContext)

    @Test fun theLockedCopyFromTheWebReadsAndWritesTheSame() {
        val web = JSONObject(InstrumentationRegistry.getInstrumentation().context.assets.open("web.json").use { it.readBytes().decodeToString() })
        val code = Backup.tidy(web.getString("typed"))
        val b = Backup.open(code, web.getString("blob"))
        assertEquals(mapOf("ask-1" to "A".repeat(43), "ask-2" to "B".repeat(42) + "A"), b.keys)
        assertEquals(setOf("ask-heard:tok_en-1", "ask-hard:tok_en-1", "ask-resting:tok2"), b.marks) // a reply not sent on stays behind
        assertEquals("grandparent" to DIED, b.people.getValue("rose").let { it.relation to it.rest })
        assertNull(b.people.getValue("søren æ").rest)
        assertTrue(b.people.values.all { it.at > 0 })
        assertEquals(b, Backup.open(code, b.seal(code)))
    }

    @Test fun questionsAreAboutThePerson() {
        assertEquals("mother", questions.guess("Mom"))
        assertEquals("mother", questions.guess(" Mamá Rosa "))
        assertEquals("grandparent", questions.guess("Opa"))
        assertNull(questions.guess("Rose"))
        assertNull(questions.guess(""))
        for (r in questions.relations) assertTrue(r.id, questions.starters(r.id).size >= 4)
        assertEquals(questions.starters("someone"), questions.starters(null))
        val (q, next) = questions.relations[0].questions[0]
        assertEquals(next, questions.next(q))
        assertEquals("Is there anything you would like to add? Only if you want to.", questions.next("$q Really?"))
    }
}
