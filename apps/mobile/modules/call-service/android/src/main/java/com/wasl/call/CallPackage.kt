package com.wasl.call

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

/** Lets the call screen, and only a call, appear over the lock screen. */
class CallPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context?): List<ReactActivityLifecycleListener> = listOf(object : ReactActivityLifecycleListener {
    override fun onCreate(activity: Activity, savedInstanceState: Bundle?) = show(activity, activity.intent)
    override fun onNewIntent(intent: Intent?): Boolean { (activityContext as? Activity)?.let { it.intent = intent; show(it, intent) }; return false }
  })

  private fun show(activity: Activity, intent: Intent?) { if (intent?.hasExtra(Notices.CALL) == true) overLock(activity, true) }

  companion object {
    fun overLock(activity: Activity, on: Boolean) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        activity.setShowWhenLocked(on)
        activity.setTurnScreenOn(on)
      }
    }
  }
}
