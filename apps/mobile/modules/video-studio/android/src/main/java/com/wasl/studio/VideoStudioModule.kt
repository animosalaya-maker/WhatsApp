package com.wasl.studio

import android.content.Context
import android.net.Uri
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VideoStudioModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private var exporter: Exporter? = null

  override fun definition() = ModuleDefinition {
    Name("VideoStudio")
    Events("onExportProgress")

    AsyncFunction("probe") { uri: String -> Media.probe(context, uri) }
    AsyncFunction("frames") { uri: String, timesMs: List<Double>, maxSide: Int, exact: Boolean -> Media.frames(context, uri, timesMs, maxSide, exact) }

    AsyncFunction("export") { project: String, promise: Promise ->
      val current = exporter ?: Exporter(context.applicationContext).also { exporter = it }
      current.start(
        Project.parse(project),
        onProgress = { sendEvent("onExportProgress", mapOf("progress" to it)) },
        onDone = { promise.resolve(Uri.fromFile(it).toString()) },
        onError = { error -> Log.w("WaslStudio", "Export failed", error); promise.reject(CodedException("EXPORT_FAILED", error.message ?: "Export failed", error)) },
        onCancelled = { promise.reject(CodedException("CANCELLED", "Cancelled", null)) },
      )
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("cancelExport") { exporter?.cancel() }.runOnQueue(Queues.MAIN)

    View(PreviewView::class) {
      Events("onTick", "onProblem")
      Prop("project") { view: PreviewView, project: String -> view.setProject(project) }
      Prop("playing") { view: PreviewView, playing: Boolean -> view.setPlaying(playing) }
      // The second number only makes repeated requests for the same moment differ.
      Prop("seek") { view: PreviewView, seek: List<Double>? -> seek?.firstOrNull()?.let { view.seekTo(it.toLong()) } }
      OnViewDestroys { view: PreviewView -> view.release() }
    }
  }
}
