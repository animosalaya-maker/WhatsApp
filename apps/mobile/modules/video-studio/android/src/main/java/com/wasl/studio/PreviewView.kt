package com.wasl.studio

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.view.TextureView
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

/** Plays the project live with its colours and motion. Text is drawn above it by the app. */
@OptIn(UnstableApi::class)
class PreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onTick by EventDispatcher<Map<String, Any>>()
  private val onProblem by EventDispatcher<Map<String, Any>>()

  private val surface = TextureView(context).also { addView(it) }
  private val handler = Handler(Looper.getMainLooper())
  private var player: ExoPlayer? = null
  private var music: ExoPlayer? = null
  private var project: Project? = null
  private var playing = false
  private var released = false

  private val tick = object : Runnable {
    override fun run() {
      if (released) return
      player?.let { onTick(mapOf("positionMs" to position().toDouble())) }
      handler.postDelayed(this, 80)
    }
  }

  init { handler.post(tick) }

  // React Native sizes only this view, not views added natively.
  override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
    surface.measure(MeasureSpec.makeMeasureSpec(right - left, MeasureSpec.EXACTLY), MeasureSpec.makeMeasureSpec(bottom - top, MeasureSpec.EXACTLY))
    surface.layout(0, 0, right - left, bottom - top)
  }

  fun setProject(json: String) {
    val next = runCatching { Project.parse(json) }.getOrElse { Log.w(TAG, "Invalid project", it); return }
    val old = project
    project = next
    if (next.clips.isEmpty()) return releasePlayers()
    val main = player ?: ExoPlayer.Builder(context).build().also { created ->
      player = created
      created.repeatMode = Player.REPEAT_MODE_ALL
      created.setVideoTextureView(surface)
      created.addListener(object : Player.Listener {
        override fun onPlayerError(error: PlaybackException) { Log.w(TAG, "Preview failed", error); onProblem(mapOf("code" to error.errorCodeName)) }
        override fun onPositionDiscontinuity(from: Player.PositionInfo, to: Player.PositionInfo, reason: Int) {
          if (reason == Player.DISCONTINUITY_REASON_AUTO_TRANSITION && to.mediaItemIndex == 0) alignMusic()
        }
      })
    }
    val looks = listOf(next.fill, next.mirror, next.motion, next.matrix?.toList())
    if (old == null || old.clips != next.clips || looks != listOf(old.fill, old.mirror, old.motion, old.matrix?.toList())) main.setVideoEffects(Looks.picture(next))
    if (old == null || old.clips != next.clips) {
      val keep = if (old == null) 0 else position(old)
      main.setMediaItems(next.clips.map { clip ->
        MediaItem.Builder().setUri(clip.uri).setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(clip.startMs).setEndPositionMs(clip.endMs).build()).build()
      })
      main.prepare()
      seekTo(keep.coerceAtMost((next.lengthMs - 1).coerceAtLeast(0)))
    } else if (!playing) seekTo(position()) // Redraws the paused picture with the new look.
    main.playbackParameters = PlaybackParameters(next.speed)
    main.volume = next.volume
    updateMusic(old, next)
    main.playWhenReady = playing
  }

  private fun updateMusic(old: Project?, next: Project) {
    val track = next.music
    if (track == null) { music?.release(); music = null; return }
    if (music == null || old?.music?.uri != track.uri || old.music.startMs != track.startMs) {
      music?.release()
      music = ExoPlayer.Builder(context).build().apply {
        repeatMode = Player.REPEAT_MODE_ALL
        setMediaItem(MediaItem.Builder().setUri(track.uri).setClippingConfiguration(MediaItem.ClippingConfiguration.Builder().setStartPositionMs(track.startMs).build()).build())
        prepare()
      }
      alignMusic()
    }
    music?.volume = track.volume
    music?.playWhenReady = playing
  }

  fun setPlaying(value: Boolean) {
    playing = value
    player?.playWhenReady = value
    music?.playWhenReady = value
    keepScreenOn = value
  }

  fun seekTo(positionMs: Long) {
    val current = project ?: return
    var rest = positionMs.coerceAtLeast(0)
    current.clips.forEachIndexed { index, clip ->
      if (rest < clip.lengthMs || index == current.clips.lastIndex) { player?.seekTo(index, rest.coerceAtMost(clip.lengthMs)); alignMusic(positionMs); return }
      rest -= clip.lengthMs
    }
  }

  private fun position(of: Project? = project): Long {
    val main = player ?: return 0
    return of?.clips.orEmpty().take(main.currentMediaItemIndex).sumOf { it.lengthMs } + main.currentPosition
  }

  /** The music starts with the first clip and repeats when it is shorter than the video. */
  private fun alignMusic(positionMs: Long = position()) {
    val track = music ?: return
    val at = (positionMs / (project?.speed ?: 1f)).toLong()
    track.seekTo(if (track.duration > 0) at % track.duration else at)
  }

  private fun releasePlayers() { player?.release(); player = null; music?.release(); music = null }

  fun release() { released = true; handler.removeCallbacks(tick); releasePlayers() }

  private companion object { const val TAG = "WaslStudio" }
}
