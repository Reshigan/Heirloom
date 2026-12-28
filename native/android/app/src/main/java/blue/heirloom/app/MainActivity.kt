package blue.heirloom.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        // Dark only: light system-bar icons whatever the device theme.
        val bars = SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
        enableEdgeToEdge(bars, bars)
        super.onCreate(savedInstanceState)
        setContent { App(vm) }
    }

    // Answers arrive while the app is away, so the list is read again on return.
    override fun onResume() {
        super.onResume()
        vm.loadAsks()
    }

    override fun onStop() {
        super.onStop()
        if (!isChangingConfigurations) vm.pausePlayback()
    }
}
