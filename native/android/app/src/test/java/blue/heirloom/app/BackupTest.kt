package blue.heirloom.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/** Against a locked copy the web's own askBackup.ts produced. What is inside it is read on a device, by OnDeviceTest. */
class BackupTest {
    private val web = File("src/test/resources/web.json").readText()
    private fun field(name: String) = Regex("\"$name\": \"((?:[^\"\\\\]|\\\\.)*)\"").find(web)!!.groupValues[1].replace("\\\"", "\"")

    @Test fun aCodeMadeOnTheWebOpensItsCopyHoweverItIsTyped() {
        assertEquals(field("code"), Backup.tidy(field("typed")))
        val inside = AskCrypto.openText(Backup.keyOf(Backup.tidy(field("typed"))), field("blob"))
        assertTrue(inside.contains("\"ask-1\":\"${"A".repeat(43)}\""))
        assertTrue(inside.contains("\"people\":${field("people")}"))
        assertThrows(Exception::class.java) { AskCrypto.openText(Backup.keyOf(Backup.newCode()), field("blob")) }
    }

    @Test fun aCodeMadeHereHasTheSameForm() {
        val code = Backup.newCode()
        assertTrue(code, Regex("([0-9A-HJKMNP-TV-Z]{4}-){5}[0-9A-HJKMNP-TV-Z]{4}").matches(code))
        assertEquals(code, Backup.tidy(" ${code.lowercase()} "))
        assertNotEquals(code, Backup.newCode())
    }

    @Test fun mergingAddsWhatIsMissingAndTheNewerPersonWins() {
        val here = Backup(mapOf("a" to "mine"), mapOf("rose" to Person("friend", at = 5), "sam" to Person("child", at = 9)), setOf("ask-heard:1", "ask-unsent:1"))
        val there = Backup(mapOf("a" to "theirs", "b" to "new"), mapOf("rose" to Person("aunt-uncle", DIED, 7), "sam" to Person("friend", at = 2), "mei" to Person(at = 1)), setOf("ask-hard:2", "ask-unsent:9", "anything"))
        assertEquals(
            Backup(mapOf("a" to "mine", "b" to "new"), mapOf("rose" to Person("aunt-uncle", DIED, 7), "sam" to Person("child", at = 9), "mei" to Person(at = 1)), setOf("ask-heard:1", "ask-unsent:1", "ask-hard:2")),
            here + there,
        )
    }
}
