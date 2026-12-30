package blue.heirloom.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * Session tokens and ask keys, as one JSON blob sealed with an AES-GCM key
 * that lives in the Android Keystore. Nothing here is ever logged.
 */
class Store private constructor(context: Context) {
    private val prefs = context.getSharedPreferences("heirloom", Context.MODE_PRIVATE)

    /**
     * True when something is stored and it could not be opened. The stored blob
     * is then left exactly as it is: nothing is saved until the app starts again.
     */
    // ponytail: a Keystore key that is truly gone (not a passing fault) leaves this
    // true until the app's data is cleared. Add an explicit "start again on this
    // phone" step if support ever sees it.
    var broken = false; private set

    private var data: JSONObject = try {
        stored(prefs.getString(BLOB, null), ::open)?.let(::JSONObject) ?: JSONObject()
    } catch (e: Exception) {
        broken = true
        JSONObject()
    }

    // Only saving may make the key. Opening never does: making one under the
    // same name would replace the key the stored blob was sealed with.
    private fun keystoreKey(create: Boolean): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        check(create) { "no key" }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build(),
            )
        }.generateKey()
    }

    private fun open(raw: ByteArray): ByteArray {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, keystoreKey(create = false), GCMParameterSpec(128, raw, 0, 12))
        return c.doFinal(raw, 12, raw.size - 12)
    }

    private fun save() {
        if (broken) return // never write over a blob that could not be read
        // The Keystore insists on choosing the iv itself.
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, keystoreKey(create = true))
        val sealed = c.iv + c.doFinal(data.toString().toByteArray(Charsets.UTF_8))
        prefs.edit().putString(BLOB, Base64.getEncoder().encodeToString(sealed)).commit()
    }

    private fun text(name: String): String? = data.optString(name).ifEmpty { null }

    val token: String? @Synchronized get() = text("token")
    val refreshToken: String? @Synchronized get() = text("refreshToken")
    val firstName: String? @Synchronized get() = text("firstName")

    @Synchronized fun setSession(token: String, refreshToken: String, firstName: String? = null) {
        data.put("token", token).put("refreshToken", refreshToken)
        if (firstName != null) data.put("firstName", firstName)
        save()
    }

    // Ask keys stay: they are the only way this device can open its own asks
    // after signing back in, and they open nothing without the server's rows.
    @Synchronized fun signOut() {
        data.remove("token"); data.remove("refreshToken"); data.remove("firstName")
        save()
    }

    /** After the account is deleted: the session and every ask key go. */
    @Synchronized fun clear() {
        if (broken) return
        data = JSONObject()
        prefs.edit().remove(BLOB).commit()
    }

    @Synchronized fun askKey(askId: String): String? =
        data.optJSONObject("keys")?.optString(askId)?.takeIf(AskCrypto::isKey)

    @Synchronized fun rememberAskKey(askId: String, key: String) {
        data.put("keys", (data.optJSONObject("keys") ?: JSONObject()).put(askId, key))
        save()
    }

    @Synchronized fun forgetAskKey(askId: String) {
        data.optJSONObject("keys")?.remove(askId)
        save()
    }

    companion object {
        private const val ALIAS = "heirloom-store"
        private const val BLOB = "sealed"
        private var one: Store? = null

        /** One for the whole app: it holds the tokens in memory, and a second copy would go stale. */
        @Synchronized fun of(context: Context): Store = one ?: Store(context.applicationContext).also { one = it }
    }
}

/**
 * The stored text, or null when nothing has been stored (a fresh install).
 * Throws when there is a blob and it cannot be opened: the caller must then
 * keep the blob, because a Keystore fault can pass and the keys are still in it.
 */
internal fun stored(blob: String?, open: (ByteArray) -> ByteArray): String? =
    blob?.let { String(open(Base64.getDecoder().decode(it)), Charsets.UTF_8) }
