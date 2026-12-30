package blue.heirloom.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import kotlin.concurrent.thread

/**
 * Tells the member an answer arrived, without a push service: while a question
 * is waiting, the phone itself asks the server about every 15 minutes and raises
 * the notice. The name is decrypted here, so no third party learns of it.
 */
// ponytail: Android decides the real timing, and for an app that is seldom opened that
// can be hours. The server's email covers the gap; move to FCM if minutes ever matter.
class AnswerCheck : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        thread {
            val again = try { check(this); false } catch (e: Exception) { e !is ApiException }
            jobFinished(params, again)
        }
        return true
    }

    override fun onStopJob(params: JobParameters) = true

    companion object {
        const val JOB = 1
        private const val CHANNEL = "answers"
        private const val TOLD = "told"
        private fun local(context: Context) = context.getSharedPreferences("heirloom-local", MODE_PRIVATE)
        private fun notes(context: Context) = context.getSystemService(NotificationManager::class.java)

        /** The member has just seen the list: nothing in it is news, and only a waiting question needs checking. */
        fun seen(context: Context, asks: List<MyAsk>) {
            local(context).edit().putStringSet(TOLD, asks.filter { it.answeredAt != null }.map { it.id }.toSet()).apply()
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (asks.none { it.answeredAt == null }) return jobs.cancel(JOB)
            // Setting it again would restart the 15 minutes on every visit.
            if (jobs.getPendingJob(JOB) != null) return
            jobs.schedule(
                JobInfo.Builder(JOB, ComponentName(context, AnswerCheck::class.java))
                    .setPeriodic(15 * 60 * 1000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build(),
            )
        }

        /** Signed out, or the account is gone. */
        fun stop(context: Context) {
            context.getSystemService(JobScheduler::class.java).cancel(JOB)
            notes(context).activeNotifications.filter { it.notification.channelId == CHANNEL }.forEach { notes(context).cancel(it.id) }
        }

        fun heard(context: Context, askId: String) = notes(context).cancel(askId.hashCode())

        private fun check(context: Context) {
            val store = Store.of(context)
            if (store.token == null) return
            val asks = Api(store) {}.call("GET", "/asks", auth = true).getJSONArray("asks")
            val answered = (0 until asks.length()).map(asks::getJSONObject).filter { !it.isNull("answeredAt") }
            val told = local(context).getStringSet(TOLD, null).orEmpty()
            val kept = store.kept
            for (ask in answered) {
                val id = ask.getString("id")
                if (id in told || mark("heard", ask.getString("token")) in kept.marks) continue
                val key = store.askKey(id) ?: continue // asked on another phone, which can open it
                val name = try { AskCrypto.openText(key, ask.getString("toName")) } catch (e: Exception) { continue }
                if (kept.people[nameKey(name)]?.rest != null) continue // nobody at rest is announced
                tell(context, id, name)
            }
            // Signing out meanwhile has already cleared the way for the next member.
            if (store.token != null) local(context).edit().putStringSet(TOLD, answered.map { it.getString("id") }.toSet()).apply()
        }

        private fun tell(context: Context, id: String, name: String) {
            if (!notes(context).areNotificationsEnabled()) return
            notes(context).createNotificationChannel(NotificationChannel(CHANNEL, "Answers", NotificationManager.IMPORTANCE_DEFAULT))
            val open = PendingIntent.getActivity(
                context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE,
            )
            notes(context).notify(
                id.hashCode(),
                Notification.Builder(context, CHANNEL).setSmallIcon(R.mipmap.ic_launcher_foreground)
                    .setContentTitle("${lead(name)} answered").setContentText("Tap to listen.")
                    .setContentIntent(open).setAutoCancel(true).build(),
            )
        }
    }
}
