package com.wasl.studio

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import java.io.File
import kotlin.math.max
import kotlin.math.roundToInt

object Media {
  private inline fun <T> read(context: Context, uri: String, action: (MediaMetadataRetriever) -> T): T {
    val reader = MediaMetadataRetriever()
    try { reader.setDataSource(context, Uri.parse(uri)); return action(reader) } finally { reader.release() }
  }

  fun probe(context: Context, uri: String): Map<String, Any> = read(context, uri) { reader ->
    fun number(key: Int) = reader.extractMetadata(key)?.toLongOrNull() ?: 0L
    val turned = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 != 0L
    val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
    val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
    mapOf(
      "durationMs" to number(MediaMetadataRetriever.METADATA_KEY_DURATION).toDouble(),
      "width" to (if (turned) height else width).toDouble(), "height" to (if (turned) width else height).toDouble(),
      "hasVideo" to (reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) == "yes"),
    )
  }

  /** Frames per second of the picture, or 30 when the file does not say. */
  fun frameRate(context: Context, uri: String): Float {
    val reader = MediaExtractor()
    return try {
      reader.setDataSource(context, Uri.parse(uri), null)
      val format = (0 until reader.trackCount).map { reader.getTrackFormat(it) }.firstOrNull { it.getString(MediaFormat.KEY_MIME)?.startsWith("video/") == true }
      if (format?.containsKey(MediaFormat.KEY_FRAME_RATE) == true) format.getInteger(MediaFormat.KEY_FRAME_RATE).toFloat().coerceIn(1f, 480f) else 30f
    } catch (_: Exception) { 30f } finally { reader.release() }
  }

  /** Saves pictures of the given moments and returns their addresses. */
  fun frames(context: Context, uri: String, timesMs: List<Double>, maxSide: Int, exact: Boolean): List<String> = read(context, uri) { reader ->
    timesMs.mapNotNull { time ->
      val option = if (exact) MediaMetadataRetriever.OPTION_CLOSEST else MediaMetadataRetriever.OPTION_CLOSEST_SYNC
      val picture = (if (Build.VERSION.SDK_INT >= 27) reader.getScaledFrameAtTime((time * 1000).toLong(), option, maxSide, maxSide) else reader.getFrameAtTime((time * 1000).toLong(), option)) ?: return@mapNotNull null
      val scale = maxSide.toFloat() / max(picture.width, picture.height)
      val small = if (scale < 1) Bitmap.createScaledBitmap(picture, (picture.width * scale).roundToInt().coerceAtLeast(1), (picture.height * scale).roundToInt().coerceAtLeast(1), true) else picture
      val file = File.createTempFile("frame-", ".jpg", context.cacheDir)
      file.outputStream().use { small.compress(Bitmap.CompressFormat.JPEG, 82, it) }
      Uri.fromFile(file).toString()
    }
  }
}
