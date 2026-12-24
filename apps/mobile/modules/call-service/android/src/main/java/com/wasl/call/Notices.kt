package com.wasl.call

import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.util.Base64
import androidx.core.app.NotificationCompat
import androidx.core.app.Person
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/** What the phone shows while the app is closed or in the background. */
object Notices {
  const val CALL = "wasl_call"
  const val ANSWER = "wasl_answer"
  const val CHAT = "wasl_chat"
  private const val RING_CHANNEL = "wasl_ring"
  private const val QUIET_CHANNEL = "wasl_ring_quiet"
  private const val MESSAGE_CHANNEL = "wasl_messages"
  private const val MISSED_CHANNEL = "wasl_missed"
  private const val ACCENT = 0xFF14E8D9.toInt()

  /** Calls that ended or were taken by the app; a late notification must not ring for them. */
  private val finished = LinkedHashSet<String>()
  @Volatile private var ringing: String? = null

  fun prefs(context: Context) = context.getSharedPreferences("wasl_push", Context.MODE_PRIVATE)
  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  fun foreground(): Boolean {
    val state = ActivityManager.RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(state)
    return state.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }
  fun locked(context: Context) = context.getSystemService(KeyguardManager::class.java).isKeyguardLocked

  fun open(sealed: String, key: String): JSONObject {
    val bytes = Base64.decode(sealed, Base64.DEFAULT)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(Base64.decode(key, Base64.DEFAULT), "AES"), GCMParameterSpec(128, bytes, 0, 12))
    return JSONObject(String(cipher.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8))
  }

  private fun channels(context: Context) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    val ring = NotificationChannel(RING_CHANNEL, "رنين المكالمات", NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 1000, 1500)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    val quiet = NotificationChannel(QUIET_CHANNEL, "المكالمات بلا رنين", NotificationManager.IMPORTANCE_HIGH).apply {
      setSound(null, null)
      lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager(context).createNotificationChannels(listOf(ring, quiet,
      NotificationChannel(MESSAGE_CHANNEL, "الرسائل", NotificationManager.IMPORTANCE_HIGH),
      NotificationChannel(MISSED_CHANNEL, "المكالمات الفائتة", NotificationManager.IMPORTANCE_DEFAULT)))
  }

  private fun activity(context: Context, code: Int, fill: Intent.() -> Unit): PendingIntent {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName)!!
    intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
    intent.fill()
    return PendingIntent.getActivity(context, code, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
  }

  /** Returns whether the phone now rings. */
  @Synchronized fun ring(context: Context, id: String, key: String, name: String, video: Boolean): Boolean {
    if (id in finished) return false
    if (ringing == id) return true
    ringing = id
    channels(context)
    val sound = prefs(context).getBoolean("ringtone", true)
    val caller = Person.Builder().setName(name).setImportant(true).build()
    val decline = PendingIntent.getBroadcast(context, 1, Intent(context, DeclineReceiver::class.java).putExtra(CALL, id).putExtra("key", key), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val answer = activity(context, 2) { putExtra(CALL, id); putExtra(ANSWER, true) }
    val show = activity(context, 3) { putExtra(CALL, id); putExtra(ANSWER, false) }
    val notification = NotificationCompat.Builder(context, if (sound) RING_CHANNEL else QUIET_CHANNEL)
      .setSmallIcon(android.R.drawable.sym_action_call)
      .setColor(ACCENT)
      .setContentTitle(name)
      .setContentText(if (video) "مكالمة فيديو واردة" else "مكالمة صوتية واردة")
      .setStyle(NotificationCompat.CallStyle.forIncomingCall(caller, decline, answer).setIsVideo(video))
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(true)
      .setAutoCancel(false)
      .setTimeoutAfter(46_000)
      .setContentIntent(show)
      // Opens over the lock screen; while the phone is used Android shows the notice at the top instead.
      .setFullScreenIntent(show, true)
      .build()
    // Rings until it is answered, not once.
    notification.flags = notification.flags or Notification.FLAG_INSISTENT
    manager(context).notify(CallService.INCOMING_ID, notification)
    return true
  }

  /** The app or another device has taken care of this call. */
  @Synchronized fun handled(context: Context, id: String?) {
    if (id != null) {
      finished.add(id)
      while (finished.size > 20) finished.remove(finished.first())
    }
    if (id == null || ringing == null || ringing == id) {
      ringing = null
      manager(context).cancel(CallService.INCOMING_ID)
    }
  }

  fun missed(context: Context, id: String, name: String, video: Boolean) {
    channels(context)
    manager(context).notify("call-$id", 7303, NotificationCompat.Builder(context, MISSED_CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_missed_call).setColor(ACCENT)
      .setContentTitle(name).setContentText(if (video) "مكالمة فيديو فائتة" else "مكالمة صوتية فائتة")
      .setCategory(NotificationCompat.CATEGORY_MISSED_CALL).setAutoCancel(true)
      .setContentIntent(activity(context, 4) { }).build())
  }

  fun message(context: Context, chat: String, name: String, text: String, at: Long) {
    channels(context)
    val previous = manager(context).activeNotifications.firstOrNull { it.tag == chat }?.notification
    val style = previous?.let { NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(it) } ?: NotificationCompat.MessagingStyle(Person.Builder().setName("أنت").build())
    style.addMessage(text, at, Person.Builder().setName(name).setKey(chat).build())
    manager(context).notify(chat, 7304, NotificationCompat.Builder(context, MESSAGE_CHANNEL)
      .setSmallIcon(android.R.drawable.stat_notify_chat).setColor(ACCENT)
      .setStyle(style).setCategory(NotificationCompat.CATEGORY_MESSAGE).setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true).setNumber(style.messages.size)
      .setContentIntent(activity(context, chat.hashCode()) { putExtra(CHAT, chat) }).build())
  }
  fun clearMessages(context: Context, chat: String) = manager(context).cancel(chat, 7304)

  /** Tells the server that this phone rings, or that the call was declined. False when the call is over. */
  fun report(context: Context, id: String, key: String, action: String): Boolean {
    val api = prefs(context).getString("api", null) ?: return true
    val connection = URL("$api/call-notice/$id").openConnection() as HttpURLConnection
    return try {
      connection.requestMethod = "POST"
      connection.connectTimeout = 8000
      connection.readTimeout = 8000
      connection.doOutput = true
      connection.setRequestProperty("Content-Type", "application/json")
      connection.outputStream.use { it.write(JSONObject().put("key", key).put("action", action).toString().toByteArray()) }
      connection.responseCode != 404
    } catch (error: java.io.IOException) {
      // Without an answer the call may well be alive.
      true
    } finally {
      connection.disconnect()
    }
  }
}
