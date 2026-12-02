package tv.monk.streams

import android.content.pm.ApplicationInfo
import androidx.annotation.OptIn
import androidx.media3.common.util.Log as Media3Log
import androidx.media3.common.util.UnstableApi
import com.brentvatne.react.ReactNativeVideoManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.cancel

@OptIn(UnstableApi::class)
class StreamConnectionsModule : Module() {
  private var connections: StreamConnections? = null

  /** Not the queue that every Expo module shares: their work must not delay a channel change. */
  private val waits = CoroutineScope(Dispatchers.IO)

  override fun definition() = ModuleDefinition {
    Name("StreamConnections")

    OnCreate {
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      // Media3 logs errors with their causes, and a cause can name the server (an unreachable host). Release builds log
      // nothing from it; react-native-video's own log stays at its default level (warnings, none with URLs).
      if ((context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) == 0) {
        Media3Log.setLogLevel(Media3Log.LOG_LEVEL_OFF)
      }
      connections = StreamConnections(context.applicationContext).also { ReactNativeVideoManager.getInstance().registerPlugin(it) }
    }

    OnDestroy {
      connections?.let {
        it.close()
        ReactNativeVideoManager.getInstance().unregisterPlugin(it)
      }
      connections = null
      waits.cancel()
    }

    // The stream closes here when the app goes to the background: JavaScript may hear of it only when shown again.
    OnActivityEntersBackground { connections?.close() }

    // Both run at once, in the order JavaScript calls them.
    Function("allow") { live: Boolean -> connections?.allow(live) }
    Function("close") { connections?.close() }

    AsyncFunction("closed") { connections?.awaitClosed() ?: true }.runOnQueue(waits)
  }
}
