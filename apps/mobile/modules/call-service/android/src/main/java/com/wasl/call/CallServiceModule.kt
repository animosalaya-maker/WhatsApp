package com.wasl.call

import android.app.NotificationManager
import android.content.ContentValues
import android.content.Intent
import android.media.AudioManager
import android.media.ToneGenerator
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Log
import android.view.WindowManager
import androidx.core.content.ContextCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.messaging.FirebaseMessaging
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class CallServiceModule : Module() {
  private var tone: ToneGenerator? = null

  override fun definition() = ModuleDefinition {
    Name("CallService")

    // Gives this phone an address for notifications. The settings come from the server and are not part of the app.
    AsyncFunction("registerPush") { config: Map<String, String>, api: String, promise: Promise ->
      val context = appContext.reactContext?.applicationContext ?: throw IllegalStateException("The app is closing.")
      Notices.prefs(context).edit().putString("api", api).apply()
      if (FirebaseApp.getApps(context).isEmpty()) {
        FirebaseApp.initializeApp(context, FirebaseOptions.Builder().setProjectId(config.getValue("projectId")).setApplicationId(config.getValue("applicationId")).setGcmSenderId(config.getValue("senderId")).setApiKey(config.getValue("apiKey")).build())
      }
      FirebaseMessaging.getInstance().token
        .addOnSuccessListener { promise.resolve(it) }
        .addOnFailureListener { promise.reject("ERR_PUSH", it.message ?: "No address for notifications", it) }
    }
    Function("pushKey") { key: String? -> appContext.reactContext?.let { Notices.prefs(it).edit().putString("key", key).commit() }; Unit }
    Function("pushSound") { on: Boolean -> appContext.reactContext?.let { Notices.prefs(it).edit().putBoolean("ringtone", on).apply() }; Unit }
    Function("callHandled") { id: String? -> appContext.reactContext?.let { Notices.handled(it, id) }; Unit }
    Function("clearMessages") { chat: String -> appContext.reactContext?.let { Notices.clearMessages(it, chat) }; Unit }
    Function("isLocked") { appContext.reactContext?.let { Notices.locked(it) } ?: false }
    Function("leaveLockScreen") { appContext.currentActivity?.let { activity -> activity.runOnUiThread { CallPackage.overLock(activity, false) } }; Unit }

    // What the person pressed to open the app; read once.
    Function("takeLaunch") {
      val intent = appContext.currentActivity?.intent
      val result = when {
        intent == null -> null
        intent.hasExtra(Notices.CALL) -> mapOf("call" to intent.getStringExtra(Notices.CALL), "answer" to intent.getBooleanExtra(Notices.ANSWER, false))
        intent.hasExtra(Notices.CHAT) -> mapOf("chat" to intent.getStringExtra(Notices.CHAT))
        else -> null
      }
      for (name in listOf(Notices.CALL, Notices.ANSWER, Notices.CHAT)) intent?.removeExtra(name)
      result
    }

    // The short beep of a second call, heard only by the person who is talking.
    Function("waitingTone") { on: Boolean ->
      try {
        tone?.release()
        tone = if (on) ToneGenerator(AudioManager.STREAM_VOICE_CALL, 80).also { it.startTone(ToneGenerator.TONE_SUP_CALL_WAITING, 45_000) } else null
      } catch (error: RuntimeException) {
        Log.w("WaslCallService", "No call waiting tone", error)
      }
    }

    // Pictures go to the phone's gallery without asking for access to the others in it.
    AsyncFunction("saveToGallery") { uri: String, name: String, mimeType: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("The app is closing.")
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw UnsupportedOperationException("Needs Android 10.")
      val values = ContentValues().apply {
        put(MediaStore.MediaColumns.DISPLAY_NAME, name)
        put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
        put(MediaStore.MediaColumns.RELATIVE_PATH, "Pictures/WASL")
        put(MediaStore.MediaColumns.IS_PENDING, 1)
      }
      val resolver = context.contentResolver
      val target = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values) ?: throw IllegalStateException("The gallery refused the picture.")
      try {
        File(Uri.parse(uri).path!!).inputStream().use { input -> resolver.openOutputStream(target)!!.use { input.copyTo(it) } }
        resolver.update(target, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
      } catch (error: Exception) {
        resolver.delete(target, null, null)
        throw error
      }
    }

    // Used while a restricted chat is open.
    Function("blockScreenshots") { on: Boolean ->
      appContext.currentActivity?.let { activity ->
        activity.runOnUiThread {
          if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE) else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
      Unit
    }

    // Translation happens on the phone; the text is not sent anywhere. The language file (about 30 MB) is fetched once.
    AsyncFunction("translate") { text: String, target: String, promise: Promise ->
      val identifier = LanguageIdentification.getClient()
      identifier.identifyLanguage(text).addOnCompleteListener { found ->
        identifier.close()
        val source = if (found.isSuccessful) found.result?.let { TranslateLanguage.fromLanguageTag(it) } else null
        if (source == null || source == target) { promise.resolve(null); return@addOnCompleteListener }
        val translator = Translation.getClient(TranslatorOptions.Builder().setSourceLanguage(source).setTargetLanguage(target).build())
        translator.downloadModelIfNeeded(DownloadConditions.Builder().build())
          .onSuccessTask { translator.translate(text) }
          .addOnSuccessListener { promise.resolve(it) }
          .addOnFailureListener { promise.reject("ERR_TRANSLATE", it.message ?: "Translation failed", it) }
          .addOnCompleteListener { translator.close() }
      }
    }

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
