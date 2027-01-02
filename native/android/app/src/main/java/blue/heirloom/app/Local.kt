package blue.heirloom.app

import android.text.format.DateFormat
import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Locale

/** Small things worked out on this phone from the server's "2026-03-01 10:00:00" UTC times. */

private fun utc(at: String): Instant? = try {
    LocalDateTime.parse(at.replace(' ', 'T').take(19)).toInstant(ZoneOffset.UTC)
} catch (e: Exception) {
    null
}

/** The phone's own order for a day, a month in full and a year: "1 December 2026" in en-ZA, where the long style prints "01". */
private fun dayMonthYear(): DateTimeFormatter = try {
    DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(Locale.getDefault(), "dMMMMy"))
} catch (e: RuntimeException) { // off the device (the unit tests) there is no android.text: the locale's long date
    DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG)
}

internal fun askedOn(createdAt: String): String =
    utc(createdAt)?.atZone(ZoneId.systemDefault())?.format(dayMonthYear()) ?: createdAt.take(10)

/** "30 December", with the year once it is not this one. */
internal fun day(at: String): String {
    val d = utc(at)?.atZone(ZoneId.systemDefault())?.toLocalDate() ?: return at.take(10)
    val pattern = DateFormat.getBestDateTimePattern(Locale.getDefault(), if (d.year == LocalDate.now().year) "dMMMM" else "dMMMMy")
    return d.format(DateTimeFormatter.ofPattern(pattern))
}

internal fun daysSince(at: String): Long = utc(at)?.let { Duration.between(it, Instant.now()).toDays() } ?: 0

internal fun reminderTitle(name: String) = "Ask $name another question?"
