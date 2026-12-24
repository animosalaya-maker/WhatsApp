package com.wasl.call

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat

/** Keeps the microphone (and camera) working while a call continues behind other apps or a locked screen. */
class CallService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra("title") ?: "WASL"
    val text = intent?.getStringExtra("text") ?: ""
    var types = 0
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      if (granted(Manifest.permission.RECORD_AUDIO)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
      if (granted(Manifest.permission.CAMERA)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
    }
    try {
      ServiceCompat.startForeground(this, ONGOING_ID, notification(this, ONGOING_CHANNEL, title, text, true), types)
    } catch (error: Exception) {
      // The call itself still works while the app is visible.
      Log.w("WaslCallService", "Foreground service was not allowed", error)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  /** The app was swiped away: the call has ended with it. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    stopSelf()
  }

  private fun granted(permission: String) = ContextCompat.checkSelfPermission(this, permission) == PackageManager.PERMISSION_GRANTED

  companion object {
    const val ONGOING_CHANNEL = "wasl_ongoing_call"
    const val INCOMING_CHANNEL = "wasl_incoming_call"
    const val ONGOING_ID = 7301
    const val INCOMING_ID = 7302

    fun createChannels(context: Context) {
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
      val manager = context.getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(NotificationChannel(ONGOING_CHANNEL, "المكالمة الجارية", NotificationManager.IMPORTANCE_LOW))
      val incoming = NotificationChannel(INCOMING_CHANNEL, "المكالمات الواردة", NotificationManager.IMPORTANCE_HIGH)
      // The app plays the ringtone itself.
      incoming.setSound(null, null)
      incoming.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
      manager.createNotificationChannel(incoming)
    }

    fun notification(context: Context, channel: String, title: String, text: String, ongoing: Boolean): Notification {
      createChannels(context)
      val launch = context.packageManager.getLaunchIntentForPackage(context.packageName)
      val open = launch?.let { PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
      return NotificationCompat.Builder(context, channel)
        .setSmallIcon(android.R.drawable.sym_action_call)
        .setContentTitle(title)
        .setContentText(text)
        .setCategory(NotificationCompat.CATEGORY_CALL)
        .setPriority(if (ongoing) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_MAX)
        .setOngoing(true)
        .setContentIntent(open)
        .build()
    }
  }
}
