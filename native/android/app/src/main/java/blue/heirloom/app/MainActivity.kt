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

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()
    private val water by lazy { WaterView(this) }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Dark only: light system-bar icons whatever the device theme.
        val bars = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        enableEdgeToEdge(bars, bars)
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) asked(intent)
        setContent {
            LaunchedEffect(vm.asks, vm.signedIn) { water.memories = if (vm.signedIn) memoryWater(vm.asks.orEmpty()) else MemoryWater() }
            App(vm)
        }
        findViewById<ViewGroup>(android.R.id.content).addView(water, 0)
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
