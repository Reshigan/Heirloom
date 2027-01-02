package blue.heirloom.app

import android.content.Context
import java.text.Bidi
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/**
 * The people a member asks, and the questions that suit each of them. The
 * questions come from cloudflare/shared/questions.json, put into the app when
 * it is built. The logic mirrors questions.ts, people.ts and asks.ts on the web.
 */

data class Starter(val q: String, val next: String)
data class Relation(val id: String, val label: String, val words: List<String>, val questions: List<Starter>)

class Questions(val relations: List<Relation>, private val neutralNext: String) {
    /** Who someone is, from what they are called, and only when the word means one thing. */
    fun guess(name: String): String? {
        val whole = nameKey(name)
        if (whole.isEmpty()) return null
        val first = whole.split(Regex("\\s+"))[0]
        return relations.firstOrNull { whole in it.words || first in it.words }?.id
    }

    fun starters(id: String?): List<String> =
        (relations.firstOrNull { it.id == (id ?: "someone") } ?: relations[0]).questions.map { it.q }

    fun label(id: String): String = relations.firstOrNull { it.id == id }?.label.orEmpty()

    /** A follow-up only for a question of ours sent as it was. Anything else gets the one neutral line. */
    fun next(asked: String): String =
        relations.flatMap { it.questions }.firstOrNull { it.q == asked }?.next ?: neutralNext

    /** For someone who has answered before: the follow-up to their last one, or one they have not been asked. */
    fun fresh(asked: List<String>, relation: String?): String {
        val follow = next(asked.firstOrNull().orEmpty())
        return (listOf(follow).filter { it != neutralNext } + starters(relation)).firstOrNull { it !in asked } ?: follow
    }

    companion object {
        fun of(context: Context): Questions =
            parse(context.assets.open("questions.json").use { it.readBytes().decodeToString() })

        fun parse(text: String): Questions {
            val o = JSONObject(text)
            return Questions(
                o.getJSONArray("relations").mapObjects { r ->
                    Relation(
                        r.getString("id"), r.getString("label"),
                        r.getJSONArray("words").let { w -> (0 until w.length()).map(w::getString) },
                        r.getJSONArray("questions").mapObjects { Starter(it.getString("q"), it.getString("next")) },
                    )
                },
                o.getString("neutralNext"),
            )
        }
    }
}

internal fun <T> JSONArray.mapObjects(f: (JSONObject) -> T): List<T> = (0 until length()).map { f(getJSONObject(it)) }

/**
 * A name at the start of a sentence of ours. One written from the right, such as
 * أمينة, is set apart with invisible marks: without them it would turn the whole
 * sentence around, and it would read "answered أمينة".
 */
fun lead(name: String) = if (Bidi.requiresBidi(name.toCharArray(), 0, name.length)) "\u2068$name\u2069" else name

const val DIED = "died"
const val QUIET = "quiet"

/** What this device remembers about someone. [at] is when it last changed, so the newer of two devices wins. */
data class Person(val relation: String? = null, val rest: String? = null, val at: Long = 0)

/** One person under one name, however it was typed. */
fun nameKey(name: String): String = name.trim().lowercase(Locale.getDefault())

// The ten dyes, on the dark ground, in the order of cloudflare/frontend/src/loom/dye.ts.
private val DYES = longArrayOf(
    0xFFD94F38, 0xFF8A5578, 0xFFC46A7A, 0xFFD4A32F, 0xFFC9941F, // madder, cochineal, kermes, saffron, weld
    0xFF7D5635, 0xFF6D8A56, 0xFF4F8A8A, 0xFF46679C, 0xFF56707A, // walnut, oakgall, woad, indigo, iron
)

/**
 * The 3dp stripe beside a person: the one place a dye shows. Hashed off their name key as the web's
 * personDye does (h = h * 31 + c over UTF-16 units, wrapped to 32 bits, which is String.hashCode; then |h| mod 10),
 * so the same person is the same colour on the web and on both phones. ARGB.
 */
fun personDye(name: String): Long = DYES[(kotlin.math.abs(nameKey(name).hashCode().toLong()) % DYES.size).toInt()]

/** One-word marks kept per ask, spelled as the web spells them so the recovery code can carry them. */
fun mark(kind: String, token: String) = "ask-$kind:$token"

/** Everyone asked, the person with news first. */
data class PersonAsks(val name: String, val asks: List<MyAsk>, val rest: String?) {
    val answered = asks.filter { it.answeredAt != null }
    val spoken = answered.filter { it.hasAudio }
    /** The voice that stands for them in a list. */
    val latest = answered.firstOrNull { it.levels != null } ?: answered.firstOrNull() ?: asks[0]
}

fun unheard(a: MyAsk, marks: Set<String>) = a.answeredAt != null && mark("heard", a.token) !in marks

/** [asks] come newest first, as the server sends them. Those this device cannot open are left out. */
fun byPerson(asks: List<MyAsk>, people: Map<String, Person>, marks: Set<String>): List<PersonAsks> =
    asks.filter { it.toName != null }.groupBy { nameKey(it.toName!!) }
        .map { (key, theirs) -> PersonAsks(theirs[0].toName!!, theirs, people[key]?.rest) }
        .sortedByDescending { p -> p.rest != DIED && p.asks.any { unheard(it, marks) } }

/**
 * Who to ask this week, or nobody. Quiet for six days after any question. Then
 * whoever answered and has waited longest: never someone at rest, still being
 * waited for, or whose last answer was hard to hear.
 */
fun thisWeek(people: List<PersonAsks>, marks: Set<String>, days: (String) -> Long = ::daysSince): PersonAsks? =
    if (people.any { days(it.asks[0].createdAt) < 6 }) null
    else people.filter { it.rest == null && it.asks[0].answeredAt != null && mark("hard", it.asks[0].token) !in marks }
        .maxByOrNull { days(it.asks[0].createdAt) }

/** Three weeks. After that the page stops counting on an answer and says so gently. */
const val LATE_DAYS = 21L

/** What is true about one person right now, in one line. */
fun standing(p: PersonAsks, marks: Set<String>, days: (String) -> Long = ::daysSince, day: (String) -> String = ::day): String {
    val n = p.answered.size
    if (p.rest == DIED) return if (n > 0) "$n ${if (n == 1) "answer" else "answers"}, kept" else "Kept here"
    if (p.asks.any { unheard(it, marks) }) return "A new answer to hear"
    val last = p.asks[0]
    if (last.answeredAt == null && p.rest == null) {
        if (last.outcome == "declined") return "Would rather not answer the last one"
        if (last.outcome == "taken_back") return "Took an answer back"
        if (mark("resting", last.token) !in marks) return if (days(last.createdAt) >= LATE_DAYS) "No answer here yet" else "Asked ${day(last.createdAt)}"
    }
    return if (n > 0) "$n ${if (n == 1) "answer" else "answers"}" else "No answers yet"
}
