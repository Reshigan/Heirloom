package blue.heirloom.app

import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONObject

class ApiException(val status: Int, message: String) : Exception(message)

/** Blocking calls; run them off the main thread. Network failures surface as IOException. */
class Api(private val store: Store, private val onSignedOut: () -> Unit) {

    /** [bytes] is a sealed recording, sent as it is in place of [body]. */
    fun call(method: String, path: String, body: JSONObject? = null, auth: Boolean = false, bytes: ByteArray? = null): JSONObject {
        if (!auth) return json(send(method, path, body, null, bytes))
        val token = store.token ?: throw signedOut()
        try {
            return json(send(method, path, body, token, bytes))
        } catch (e: ApiException) {
            if (e.status != 401) throw e
        }
        val fresh = refresh(token) ?: throw signedOut()
        try {
            return json(send(method, path, body, fresh, bytes))
        } catch (e: ApiException) {
            throw if (e.status == 401) signedOut() else e
        }
    }

    /**
     * Deletes the account. A wrong password comes back as 401, which [call] would
     * take for a lapsed session and sign the member out, so the session is
     * freshened first and the delete itself is sent once, as it is.
     */
    fun deleteAccount(password: String) {
        call("GET", "/asks", auth = true)
        send("DELETE", "/settings/account", JSONObject().put("password", password).put("confirmation", "DELETE"), store.token)
    }

    fun bytes(path: String): ByteArray = send("GET", path, null, null)

    fun logout(token: String) {
        try { send("POST", "/auth/logout", null, token) } catch (e: Exception) { /* signing out regardless */ }
    }

    private fun signedOut(): ApiException {
        store.signOut()
        onSignedOut()
        return ApiException(401, "Please sign in again.")
    }

    // Synchronized because a refresh token works once: two calls that hit 401
    // together must not both spend it. The second finds the new token and uses it.
    // The lock is shared: the background check has an Api of its own.
    private fun refresh(stale: String): String? = synchronized(refreshing) { spend(stale) }

    private fun spend(stale: String): String? {
        store.token?.let { if (it != stale) return it }
        val refreshToken = store.refreshToken ?: return null
        val r = try {
            json(send("POST", "/auth/refresh", JSONObject().put("refreshToken", refreshToken), null))
        } catch (e: ApiException) {
            if (e.status in 400..403) return null
            throw e
        }
        store.setSession(r.getString("token"), r.getString("refreshToken"))
        return r.getString("token")
    }

    private fun json(bytes: ByteArray): JSONObject =
        if (bytes.isEmpty()) JSONObject() else JSONObject(String(bytes, Charsets.UTF_8))

    private fun send(method: String, path: String, body: JSONObject?, token: String?, bytes: ByteArray? = null): ByteArray {
        val c = URL(BASE + path).openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 15_000
            c.readTimeout = 60_000
            c.setRequestProperty("Accept", "application/json")
            if (token != null) c.setRequestProperty("Authorization", "Bearer $token")
            val sent = bytes ?: body?.toString()?.toByteArray(Charsets.UTF_8)
            if (sent != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", if (bytes != null) "application/octet-stream" else "application/json")
                c.outputStream.use { it.write(sent) }
            }
            val status = c.responseCode
            if (status in 200..299) return c.inputStream.use { it.readBytes() }
            val raw = c.errorStream?.use { it.readBytes() } ?: ByteArray(0)
            val message = try { JSONObject(String(raw, Charsets.UTF_8)).optString("error") } catch (e: Exception) { "" }
            throw ApiException(status, message)
        } finally {
            c.disconnect()
        }
    }

    companion object {
        private val refreshing = Any()

        /** Only the instrumented walk-through changes this, to reach a local worker. */
        @Volatile var BASE = "https://api.heirloom.blue/api"
    }
}
