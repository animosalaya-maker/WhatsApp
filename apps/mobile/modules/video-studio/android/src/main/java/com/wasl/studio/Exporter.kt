package com.wasl.studio

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.ChannelMixingAudioProcessor
import androidx.media3.common.audio.ChannelMixingMatrix
import androidx.media3.common.audio.SonicAudioProcessor
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.FrameDropEffect
import androidx.media3.effect.SpeedChangeEffect
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import java.io.File

/** Turns a project into one MP4 file. Must be used on the main thread. */
@OptIn(UnstableApi::class)
class Exporter(private val context: Context) {
  private val handler = Handler(Looper.getMainLooper())
  private var transformer: Transformer? = null
  private var output: File? = null
  private var onCancel: (() -> Unit)? = null

  fun start(project: Project, onProgress: (Int) -> Unit, onDone: (File) -> Unit, onError: (Exception) -> Unit, onCancelled: () -> Unit) {
    cancel()
    val file = File.createTempFile("reel-", ".mp4", context.cacheDir)
    val current = Transformer.Builder(context)
      .setVideoMimeType(MimeTypes.VIDEO_H264)
      .setAudioMimeType(MimeTypes.AUDIO_AAC)
      .setEncoderFactory(DefaultEncoderFactory.Builder(context).setRequestedVideoEncoderSettings(VideoEncoderSettings.Builder().setBitrate(BITRATE).build()).build())
      .addListener(object : Transformer.Listener {
        override fun onCompleted(composition: Composition, exportResult: ExportResult) { finish(); onDone(file) }
        override fun onError(composition: Composition, exportResult: ExportResult, exportException: ExportException) { finish(); file.delete(); onError(exportException) }
      })
      .build()
    transformer = current; output = file; onCancel = onCancelled
    try { current.start(composition(project), file.absolutePath) } catch (error: Exception) { finish(); file.delete(); return onError(error) }
    val holder = ProgressHolder()
    handler.post(object : Runnable {
      override fun run() {
        if (transformer !== current) return
        if (current.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) onProgress(holder.progress)
        handler.postDelayed(this, 250)
      }
    })
  }

  fun cancel() {
    val current = transformer ?: return
    val file = output
    val cancelled = onCancel
    finish()
    current.cancel()
    file?.delete()
    cancelled?.invoke()
  }

  private fun finish() { transformer = null; output = null; onCancel = null }

  private fun composition(project: Project): Composition {
    require(project.clips.isNotEmpty()) { "No clips." }
    val picture = buildList<Effect> {
      addAll(Looks.picture(project))
      Looks.text(context, project)?.let { add(it) }
      if (project.speed != 1f) add(SpeedChangeEffect(project.speed))
    }
    val rates = project.clips.map { it.uri }.distinct().associateWith { Media.frameRate(context, it) }
    val clips = project.clips.map { clip ->
      // Media3's default frame dropper can run out of memory slots between clips, so frames are dropped by a fixed ratio.
      val rate = rates.getValue(clip.uri)
      val dropped = if (rate * project.speed > 40f) listOf(FrameDropEffect.createSimpleFrameDropEffect(rate, 30f / project.speed)) else emptyList()
      val sound = buildList<AudioProcessor> {
        add(volume(project.volume))
        if (project.speed != 1f) add(SonicAudioProcessor().apply { setSpeed(project.speed) })
      }
      EditedMediaItem.Builder(item(clip.uri, clip.startMs, clip.endMs)).setRemoveAudio(project.volume == 0f).setEffects(Effects(sound, dropped + picture)).build()
    }
    val sequences = mutableListOf(EditedMediaItemSequence.Builder(clips).build())
    project.music?.takeIf { it.volume > 0f }?.let { music ->
      // Not a looping sequence: Media3 1.5 ignores the speed when it decides how long to repeat it.
      val parts = project.musicParts().map { part ->
        EditedMediaItem.Builder(item(music.uri, part.first, part.last + 1)).setRemoveVideo(true).setEffects(Effects(listOf(volume(music.volume)), emptyList())).build()
      }
      if (parts.isNotEmpty()) sequences += EditedMediaItemSequence.Builder(parts).build()
    }
    return Composition.Builder(sequences)
      // Silence where a clip has no sound: otherwise clips with and without sound could not be joined.
      .experimentalSetForceAudioTrack(true)
      .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
      .build()
  }

  private fun item(uri: String, startMs: Long, endMs: Long) = MediaItem.Builder().setUri(uri).setClippingConfiguration(
    MediaItem.ClippingConfiguration.Builder().setStartPositionMs(startMs).setEndPositionMs(endMs).build(),
  ).build()

  /** Always stereo, whatever the phone recorded. */
  private fun volume(level: Float) = ChannelMixingAudioProcessor().apply {
    putChannelMixingMatrix(ChannelMixingMatrix.create(1, 2).scaleBy(level))
    putChannelMixingMatrix(ChannelMixingMatrix.create(2, 2).scaleBy(level))
    for (channels in 3..8) {
      val share = level / ((channels + 1) / 2)
      putChannelMixingMatrix(ChannelMixingMatrix(channels, 2, FloatArray(channels * 2) { if (it / 2 % 2 == it % 2) share else 0f }))
    }
  }

  private companion object { const val BITRATE = 3_500_000 }
}
