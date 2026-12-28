package blue.heirloom.app

import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * End-to-end encryption for the Ask loop. Must match
 * cloudflare/frontend/src/lib/askCrypto.ts byte for byte:
 * sealed bytes = 12-byte iv + AES-256-GCM ciphertext + 16-byte tag.
 */
object AskCrypto {
    private const val PREFIX = "e2e:v1:"
    private val KEY_SHAPE = Regex("^[A-Za-z0-9_-]{43}$")
    private val random = SecureRandom()

    fun newKey(): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(32).also(random::nextBytes))

    fun isKey(k: String?): Boolean = k != null && KEY_SHAPE.matches(k)

    private fun cipher(mode: Int, key: String, iv: ByteArray): Cipher {
        require(isKey(key)) { "not an ask key" }
        return Cipher.getInstance("AES/GCM/NoPadding").apply {
            init(mode, SecretKeySpec(Base64.getUrlDecoder().decode(key), "AES"), GCMParameterSpec(128, iv))
        }
    }

    fun sealBytes(key: String, plain: ByteArray): ByteArray {
        val iv = ByteArray(12).also(random::nextBytes)
        return iv + cipher(Cipher.ENCRYPT_MODE, key, iv).doFinal(plain)
    }

    /** Throws if the key is wrong or the bytes were altered. */
    fun openBytes(key: String, sealed: ByteArray): ByteArray {
        require(sealed.size >= 28) { "too short" }
        return cipher(Cipher.DECRYPT_MODE, key, sealed.copyOfRange(0, 12)).doFinal(sealed, 12, sealed.size - 12)
    }

    fun sealText(key: String, text: String): String =
        PREFIX + Base64.getEncoder().encodeToString(sealBytes(key, text.toByteArray(Charsets.UTF_8)))

    /** Throws if the key is wrong, the text was altered, or it was never sealed. */
    fun openText(key: String, sealed: String): String {
        require(sealed.startsWith(PREFIX)) { "not sealed" }
        return String(openBytes(key, Base64.getDecoder().decode(sealed.substring(PREFIX.length))), Charsets.UTF_8)
    }

    /** The link a relative opens. The key rides after the #. */
    fun link(token: String, key: String): String = "https://heirloom.blue/q/$token#$key"
}
