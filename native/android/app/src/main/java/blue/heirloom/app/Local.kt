package blue.heirloom.app

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.time.format.TextStyle
import java.util.Locale

/** Small things worked out on this phone from the server's "2026-03-01 10:00:00" UTC times. */

private fun utc(at: String): Instant? = try {
    LocalDateTime.parse(at.replace(' ', 'T').take(19)).toInstant(ZoneOffset.UTC)
} catch (e: Exception) {
    null
}

internal fun askedOn(createdAt: String): String =
    utc(createdAt)?.atZone(ZoneId.systemDefault())?.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG)) ?: createdAt.take(10)

/** The end of "Sent …": today, yesterday, on Monday, and past a week the date. */
internal fun sentDay(createdAt: String, today: LocalDate = LocalDate.now(), zone: ZoneId = ZoneId.systemDefault(), locale: Locale = Locale.getDefault()): String {
    val day = utc(createdAt)?.atZone(zone)?.toLocalDate() ?: return "on ${createdAt.take(10)}"
    val ago = today.toEpochDay() - day.toEpochDay()
    return when {
        ago <= 0 -> "today"
        ago == 1L -> "yesterday"
        ago < 7 -> "on " + day.dayOfWeek.getDisplayName(TextStyle.FULL, locale)
        else -> "on " + day.format(DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).withLocale(locale))
    }
}

/** "Send again" is offered once a question has waited three days. */
internal fun sendAgainDue(createdAt: String, now: Instant = Instant.now()): Boolean =
    utc(createdAt)?.let { Duration.between(it, now).toDays() >= 3 } ?: false

/** The answer to lead the home screen with: the newest this device can open and has not heard. */
internal fun firstUnheard(asks: List<MyAsk>, heard: Set<String>): MyAsk? =
    asks.filter { it.answeredAt != null && it.share != null && it.id !in heard }.maxByOrNull { it.answeredAt!! }

internal fun reminderTitle(name: String) = "Ask $name another question?"
