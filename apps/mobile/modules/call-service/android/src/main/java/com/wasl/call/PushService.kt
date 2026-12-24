package com.wasl.call

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlin.concurrent.thread

/** Runs when a notification arrives, also when the app is closed. */
class PushService : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    val key = Notices.prefs(this).getString("key", null) ?: return
    try {
      val data = Notices.open(message.data["e"] ?: return, key)
      when (data.getString("type")) {
        // An open app shows its own notice.
        "call" -> if (!Notices.foreground()) {
          val id = data.getString("callId")
          val secret = data.getString("key")
          if (Notices.ring(this, id, secret, data.getString("name"), data.optBoolean("video")) && !Notices.report(this, id, secret, "ringing")) Notices.handled(this, id)
        }
        "call_end" -> {
          Notices.handled(this, data.getString("callId"))
          if (data.optBoolean("missed") && !Notices.foreground()) Notices.missed(this, data.getString("callId"), data.getString("name"), data.optBoolean("video"))
        }
        "message" -> if (!Notices.foreground()) Notices.message(this, data.getString("conversationId"), data.getString("name"), data.getString("text"), data.getLong("at"))
      }
    } catch (error: Exception) {
      // Encrypted for an account that has been signed out here.
      Log.w("WaslPush", "Ignored a notification: ${error.javaClass.simpleName}")
    }
  }

  // The app registers its current address on every start.
  override fun onNewToken(token: String) {}
}

class DeclineReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val id = intent.getStringExtra(Notices.CALL) ?: return
    val key = intent.getStringExtra("key") ?: return
    Notices.handled(context, id)
    val pending = goAsync()
    thread { try { Notices.report(context, id, key, "decline") } finally { pending.finish() } }
  }
}
