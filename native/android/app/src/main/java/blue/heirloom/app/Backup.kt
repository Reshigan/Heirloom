package blue.heirloom.app

import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64
import org.json.JSONArray
import org.json.JSONObject

/**
 * One code that brings every voice back after a lost phone. The keys to a
 * member's questions, and the marks kept beside them, are locked under a code
 * made here. The server stores the locked copy and never sees the code.
 *
 * Must match cloudflare/frontend/src/lib/askBackup.ts, so a code made on the
 * web opens here and the other way round.
 */
data class Backup(val keys: Map<String, String>, val people: Map<String, Person>, val marks: Set<String>) {

    /** This device, with what it was missing from [other]. For a person, the newer of the two is kept. */
    operator fun plus(other: Backup) = Backup(
        other.keys + keys,
        people + other.people.filter { (name, p) -> people[name]?.let { p.at > it.at } ?: true },
        marks + other.marks.filter(MARKS::matches),
    )

    fun seal(code: String): String = AskCrypto.sealText(keyOf(code), json().toString())

    private fun json() = JSONObject().put("keys", JSONObject(keys)).put("people", peopleJson(people)).put("marks", JSONArray(marks))

    companion object {
        // Only these travel. Others, such as a reply not yet sent on, belong to one device.
        val MARKS = Regex("^ask-(heard|hard|resting):[A-Za-z0-9_-]+$")

        // No I, L, O or U: read aloud or copied by hand, they are mistaken for others.
        private const val LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

        /** Six groups of four: 120 random bits. */
        fun newCode(): String = ByteArray(24).also(SecureRandom()::nextBytes)
            .map { LETTERS[it.toInt() and 31] }.chunked(4).joinToString("-") { it.joinToString("") }

        /** What someone typed, as it was made: case, spaces and look-alike letters forgiven. */
        fun tidy(typed: String): String = typed.uppercase(java.util.Locale.ROOT).replace('O', '0').replace(Regex("[IL]"), "1")
            .replace(Regex("[^0-9A-Z]"), "").chunked(4).joinToString("-")

        // The code is 120 random bits, so one hash is enough: there is nothing to guess.
        fun keyOf(code: String): String = Base64.getUrlEncoder().withoutPadding()
            .encodeToString(MessageDigest.getInstance("SHA-256").digest("heirloom-backup:$code".toByteArray()))

        /** Throws if the code is wrong. */
        fun open(code: String, blob: String): Backup {
            val o = JSONObject(AskCrypto.openText(keyOf(code), blob))
            val marks = o.getJSONArray("marks")
            return Backup(strings(o.getJSONObject("keys")), people(o.getJSONObject("people")), (0 until marks.length()).map(marks::getString).toSet())
        }

        fun strings(o: JSONObject): Map<String, String> = o.keys().asSequence().associateWith(o::getString)

        fun people(o: JSONObject): Map<String, Person> = o.keys().asSequence().associateWith { name ->
            o.getJSONObject(name).let { Person(it.str("relation"), it.str("rest"), it.optLong("at")) }
        }

        fun peopleJson(people: Map<String, Person>) = JSONObject().apply {
            // org.json leaves a null value out, as the web leaves out what is not set.
            people.forEach { (name, p) -> put(name, JSONObject().put("relation", p.relation).put("rest", p.rest).put("at", p.at)) }
        }
    }
}

// org.json's optString turns a JSON null into the text "null".
internal fun JSONObject.str(name: String): String? = if (isNull(name)) null else getString(name)
