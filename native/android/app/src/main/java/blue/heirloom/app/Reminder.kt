package blue.heirloom.app

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri

/**
 * One local reminder, two days after an answer is first heard: "Ask {name}
 * another question?". It is composed here because the server cannot read names.
 * The name travels only in the alarm's own intent; nothing is written or logged.
 * Shown only when notifications are already allowed: this never asks for them.
 */
// ponytail: alarms do not survive a restart of the phone, so a reminder set before one is
// lost. Keep the due times in the Store and set them again on boot if that matters.
// ponytail: the manifest does not declare POST_NOTIFICATIONS (push is not built), so on
// Android 13 and later notifications are never allowed and this stays silent there.
class Reminder : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val name = intent.getStringExtra(NAME) ?: return
        val notes = context.getSystemService(NotificationManager::class.java)
        if (!notes.areNotificationsEnabled()) return
        notes.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT))
        val open = PendingIntent.getActivity(
            context, 0,
            Intent(context, MainActivity::class.java).setData(about(name)).putExtra(NAME, name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        notes.notify(
            id(name),
            Notification.Builder(context, CHANNEL).setSmallIcon(R.mipmap.ic_launcher_foreground)
                .setContentTitle(reminderTitle(name)).setContentIntent(open).setAutoCancel(true).build(),
        )
    }

    companion object {
        /** The intent extra that opens the ask form with this name filled in. */
        const val NAME = "ask"
        private const val CHANNEL = "reminders"
        private const val TWO_DAYS = 2 * 24 * 60 * 60 * 1000L

        // One reminder a person: the name is the alarm's identity, so asking them again finds it.
        private fun about(name: String) = Uri.parse("heirloom:ask/" + Uri.encode(name.trim().lowercase()))
        private fun id(name: String) = name.trim().lowercase().hashCode()
        private fun alarm(context: Context, name: String) = PendingIntent.getBroadcast(
            context, 0, Intent(context, Reminder::class.java).setData(about(name)).putExtra(NAME, name.trim()),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        /** Inexact, which needs no permission: about two days from now. */
        fun set(context: Context, name: String) {
            context.getSystemService(AlarmManager::class.java).set(AlarmManager.RTC, System.currentTimeMillis() + TWO_DAYS, alarm(context, name))
        }

        fun cancel(context: Context, name: String) {
            context.getSystemService(AlarmManager::class.java).cancel(alarm(context, name))
            context.getSystemService(NotificationManager::class.java).cancel(id(name))
        }
    }
}
