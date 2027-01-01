package blue.heirloom.app

import android.content.Intent
import android.os.Bundle
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.LaunchedEffect
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()
    private val water by lazy { WaterView(this) }

    override fun onCreate(savedInstanceState: Bundle?) {
        setTheme(R.style.AppTheme) // the launch window's mark is not kept behind the screens
        // Dark only: light system-bar icons whatever the device theme.
        val bars = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        enableEdgeToEdge(bars, bars)
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) asked(intent)
        setContent {
            LaunchedEffect(vm.asks, vm.signedIn) {
                val marks = vm.kept.marks
                water.memories = if (vm.signedIn) memoryWater(vm.asks.orEmpty()) { unheard(it, marks) } else MemoryWater()
            }
            // The water listens too: an answer's current moves with the voice.
            LaunchedEffect(vm.deck.playing) {
                while (vm.deck.playing) { water.speaking = vm.deck.speaking(); vm.step(water.speaking.first, "heard"); delay(100) }
                water.speaking = water.speaking.first to 0.0
            }
            App(vm)
        }
        findViewById<ViewGroup>(android.R.id.content).addView(water, 0)
        theWater = java.lang.ref.WeakReference(water)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        asked(intent)
    }

    // The reminder was tapped: the ask form, with their name in it.
    private fun asked(intent: Intent) {
        intent.getStringExtra(Reminder.NAME)?.let { vm.askAgain(it) }
    }

    // Answers arrive while the app is away, so the list is read again on return.
    override fun onResume() {
        super.onResume()
        water.flow()
        vm.loadAsks()
    }

    override fun onPause() {
        water.rest()
        super.onPause()
    }

    override fun onStop() {
        super.onStop()
        if (!isChangingConfigurations) vm.leave()
    }
}
