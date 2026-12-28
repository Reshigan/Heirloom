package blue.heirloom.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class AskCryptoTest {
    // Gradle runs unit tests with the module directory (native/android/app) as the working directory.
    private val vector = File("../../test-vector.json").readText()
    private fun field(name: String) = Regex("\"$name\"\\s*:\\s*\"([^\"]*)\"").find(vector)!!.groupValues[1]

    @Test fun opensTheWebTestVector() {
        assertEquals(field("plaintext"), AskCrypto.openText(field("key"), field("sealed")))
    }

    @Test fun sealThenOpenRoundTrips() {
        val key = AskCrypto.newKey()
        assertTrue(AskCrypto.isKey(key))
        val text = "Ouma, wat was jou gunsteling liedjie? — 你好"
        val sealed = AskCrypto.sealText(key, text)
        assertTrue(sealed.startsWith("e2e:v1:"))
        assertEquals(text, AskCrypto.openText(key, sealed))
        val bytes = ByteArray(5000) { it.toByte() }
        val sealedBytes = AskCrypto.sealBytes(key, bytes)
        assertEquals(bytes.size + 28, sealedBytes.size)
        assertTrue(bytes.contentEquals(AskCrypto.openBytes(key, sealedBytes)))
    }

    @Test fun wrongKeyFails() {
        val sealed = AskCrypto.sealText(AskCrypto.newKey(), "secret")
        assertThrows(Exception::class.java) { AskCrypto.openText(AskCrypto.newKey(), sealed) }
        assertThrows(Exception::class.java) { AskCrypto.openText(field("key"), "plain text") }
    }
}
