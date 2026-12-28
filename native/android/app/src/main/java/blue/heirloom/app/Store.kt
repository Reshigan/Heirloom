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
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("heirloom", Context.MODE_PRIVATE)
    private var data: JSONObject = load()

    private fun keystoreKey(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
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

    // Unreadable (fresh install, or a Keystore key that did not survive) means
    // empty: the member signs in again and older asks show as locked.
    private fun load(): JSONObject = try {
        val raw = Base64.getDecoder().decode(prefs.getString(BLOB, null)!!)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, keystoreKey(), GCMParameterSpec(128, raw, 0, 12))
        JSONObject(String(c.doFinal(raw, 12, raw.size - 12), Charsets.UTF_8))
    } catch (e: Exception) {
        JSONObject()
    }

    private fun save() {
        // The Keystore insists on choosing the iv itself.
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, keystoreKey())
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

    private companion object {
        const val ALIAS = "heirloom-store"
        const val BLOB = "sealed"
    }
}
