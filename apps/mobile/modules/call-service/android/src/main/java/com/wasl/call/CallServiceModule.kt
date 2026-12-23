package com.wasl.call

import android.app.NotificationManager
import android.content.Intent
import android.util.Log
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class CallServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CallService")

    Function("start") { title: String, text: String ->
      appContext.reactContext?.let { context ->
        try {
          ContextCompat.startForegroundService(context, Intent(context, CallService::class.java).putExtra("title", title).putExtra("text", text))
        } catch (error: Exception) {
          Log.w("WaslCallService", "Could not start the call service", error)
        }
      }
    }

    Function("stop") {
      appContext.reactContext?.let { it.stopService(Intent(it, CallService::class.java)) }
      Unit
    }

    Function("showIncoming") { title: String, text: String ->
      appContext.reactContext?.let { context ->
        context.getSystemService(NotificationManager::class.java)
          .notify(CallService.INCOMING_ID, CallService.notification(context, CallService.INCOMING_CHANNEL, title, text, false))
      }
    }

    Function("hideIncoming") {
      appContext.reactContext?.getSystemService(NotificationManager::class.java)?.cancel(CallService.INCOMING_ID)
      Unit
    }
  }
}
