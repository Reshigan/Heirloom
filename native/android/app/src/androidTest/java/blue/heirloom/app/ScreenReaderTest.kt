package blue.heirloom.app

import android.os.Bundle
import android.os.ParcelFileDescriptor
import android.view.accessibility.AccessibilityNodeInfo
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID
import org.junit.Assert.assertEquals
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * The whole loop, seen and touched only through what a screen reader is given,
 * with the real clock and the real ripples: a Compose rule would hold those still.
 */
@RunWith(AndroidJUnit4::class)
class ScreenReaderTest {
    private val inst = InstrumentationRegistry.getInstrumentation()
    private val api = "http://10.0.2.2:8787/api"
    private val args = InstrumentationRegistry.getArguments()
    private val name = args.getString("person")?.replace('_', ' ') ?: "Rose"

    @Test fun theLoopIsUsableWithoutSeeingIt() {
        assumeTrue("no local worker on :8787", runCatching { post("/asks", ByteArray(0)) }.getOrNull() == 401)
        Api.BASE = api
        val store = Store.of(inst.targetContext)
        store.clear()
        shell("pm grant blue.heirloom.app android.permission.POST_NOTIFICATIONS")
        shell("pm grant blue.heirloom.app android.permission.RECORD_AUDIO")
        var app = ActivityScenario.launch(MainActivity::class.java)
        try {
            type("Who would you like to ask?", name)
            type("Your question", "What did the house you grew up in smell of?")
            tap("Ask this question")
            type("Your first name", "Maya")
            type("Your last name", "Tester")
            type("Email", "ui-${UUID.randomUUID().toString().take(8)}@example.test")
            val password = UUID.randomUUID().toString()
            type(NEW_PASSWORD, password)
            find { it.isCheckable }.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            tap("Keep my question and go on")
            find { said(it) == "Ask someone a question" }

            type("Who would you like to ask?", name)
            type("Your question", "What did the house you grew up in smell of?")
            tap("Say it aloud")
            find { said(it) == "I am finished" }
            shot("recording", 3000)
            tap("I am finished")
            find { said(it) == "Listen to it" }
            shot("said")
            tap("Ask this question")
            find { said(it) == "Ready for $name" }
            shot("ready")

            val (id, key) = store.kept.keys.entries.single()
            val token = Api(store) {}.call("GET", "/asks", auth = true).getJSONArray("asks").getJSONObject(0).also { assertEquals(id, it.getString("id")) }.getString("token")
            val shape = URLEncoder.encode(AskCrypto.sealText(key, "013653772440266499478313539a59b645128a5ad96961585aea7da44348db8f"), "UTF-8")
            val voice = inst.context.assets.open("spoken.m4a").use { it.readBytes() }
            assertEquals(201, post("/asks/public/$token/answer?type=audio/mp4&shape=$shape", AskCrypto.sealBytes(key, voice)))
            app.close()
            app = ActivityScenario.launch(MainActivity::class.java)
            find { said(it) == "${lead(name)} answered" }
            shot("answered")
            tap("Listen")
            find { said(it) == "Go on without listening" }
            shot("before")
            tap("Listen")
            shot("playing", 6000)
            tap("Pause")
            tap("Answer with my voice")
            find { said(it) == "I am finished" }
            shot("replying", 3000)
            tap("I am finished")
            tap("Send my reply")
            find { said(it) == "Your reply is saved. $name does not know yet." }
            shot("replied")
            tap("I told them myself")
            tap("Back")
            find { said(it) == "Your people" }
            shot("home")
            tap("Delete my account")
            type("Your password", password)
            tap("Delete my account and everything in it")
            tap("Yes, delete it all for good")
            find { said(it) == "Your account has been deleted." }
        } finally {
            app.close()
        }
    }

    private fun said(n: AccessibilityNodeInfo) = n.text?.toString()?.ifEmpty { null } ?: n.contentDescription?.toString()

    /** What is read out for a button or a field: its own words, or those of what is inside it. */
    private fun named(n: AccessibilityNodeInfo, label: String) =
        walk(n).any { said(it).equals(label, ignoreCase = true) || it.contentDescription?.toString() == label }

    private fun walk(n: AccessibilityNodeInfo?): Sequence<AccessibilityNodeInfo> = sequence {
        if (n == null) return@sequence
        yield(n)
        for (i in 0 until n.childCount) yieldAll(walk(n.getChild(i)))
    }

    /** The node, once it is there. What is off the screen is not in the tree, so this scrolls down for it, and back up. */
    private fun find(what: (AccessibilityNodeInfo) -> Boolean): AccessibilityNodeInfo {
        val until = System.currentTimeMillis() + 30_000
        var way = AccessibilityNodeInfo.ACTION_SCROLL_FORWARD
        var looks = 0
        val told = LinkedHashSet<String>()
        while (System.currentTimeMillis() < until) {
            val all = walk(inst.uiAutomation.rootInActiveWindow).toList()
            all.firstOrNull(what)?.let { return it }
            told += all.mapNotNull(::said)
            Thread.sleep(200)
            if (++looks % 5 == 0 && all.firstOrNull { it.isScrollable && !it.isEditable }?.performAction(way) != true) {
                way = AccessibilityNodeInfo.ACTION_SCROLL_FORWARD + AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD - way
            }
        }
        shell("screencap -p /sdcard/Download/real-failed.png")
        throw AssertionError("a screen reader is not told of it. It was told of: $told")
    }

    private fun tap(label: String) {
        val n = find { it.isClickable && it.isEnabled && named(it, label) }
        n.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SHOW_ON_SCREEN.id)
        assertEquals(true, n.performAction(AccessibilityNodeInfo.ACTION_CLICK))
        Thread.sleep(400)
    }

    private fun type(label: String, value: String) {
        val n = find { it.isEditable && named(it, label) && it.refresh() } // refresh: the tree may still hold a field that has moved off the screen
        assertEquals(label, true, n.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, value) }))
        Thread.sleep(200)
    }

    private fun shot(what: String, after: Long = 1500) {
        val set = args.getString("shots") ?: return
        Thread.sleep(after)
        shell("screencap -p /sdcard/Download/real-$set-$what.png")
    }

    private fun shell(cmd: String) =
        ParcelFileDescriptor.AutoCloseInputStream(inst.uiAutomation.executeShellCommand(cmd)).use { it.readBytes() }

    private fun post(path: String, body: ByteArray): Int = (URL(api + path).openConnection() as HttpURLConnection).run {
        requestMethod = "POST"
        doOutput = true
        setRequestProperty("Content-Type", "application/octet-stream")
        outputStream.use { it.write(body) }
        responseCode
    }
}
