package com.wasl.studio

import org.json.JSONArray
import org.json.JSONObject

const val FRAME_WIDTH = 720
const val FRAME_HEIGHT = 1280

data class Clip(val uri: String, val startMs: Long, val endMs: Long) { val lengthMs get() = endMs - startMs }
data class Music(val uri: String, val startMs: Long, val durationMs: Long, val volume: Float)

/** Position and size are fractions of the frame, so the preview and the finished video agree. */
data class Label(val text: String, val x: Float, val y: Float, val size: Float, val color: Int, val box: Int, val font: String)

/** The edit as described by the app. The same description drives the preview and the export. */
data class Project(
  val clips: List<Clip>, val speed: Float, val volume: Float, val music: Music?,
  val fill: Boolean, val mirror: Boolean, val motion: String, val matrix: FloatArray?, val labels: List<Label>,
) {
  val lengthMs get() = clips.sumOf { it.lengthMs }
  val finalMs get() = (lengthMs / speed).toLong()

  /** The parts of the music file that together last as long as the finished video. */
  fun musicParts(): List<LongRange> {
    val track = music ?: return emptyList()
    val available = track.durationMs - track.startMs
    if (available < 200) return emptyList()
    return (0 until finalMs step available).map { from -> track.startMs until track.startMs + minOf(available, finalMs - from) }
  }

  companion object {
    fun parse(json: String): Project {
      val root = JSONObject(json)
      val music = root.optJSONObject("music")
      val matrix = root.optJSONArray("matrix")
      return Project(
        clips = root.getJSONArray("clips").objects().map { Clip(it.getString("uri"), it.getLong("startMs"), it.getLong("endMs")) }.filter { it.lengthMs > 0 },
        speed = root.optDouble("speed", 1.0).toFloat().coerceIn(0.25f, 4f),
        volume = root.optDouble("volume", 1.0).toFloat().coerceIn(0f, 1f),
        music = music?.let { Music(it.getString("uri"), it.optLong("startMs", 0), it.getLong("durationMs"), it.optDouble("volume", 1.0).toFloat().coerceIn(0f, 1f)) },
        fill = root.optBoolean("fill", true),
        mirror = root.optBoolean("mirror", false),
        motion = root.optString("motion", "none"),
        matrix = matrix?.takeIf { it.length() == 16 }?.let { values -> FloatArray(16) { values.getDouble(it).toFloat() } },
        labels = root.optJSONArray("labels")?.objects().orEmpty().map {
          Label(it.getString("text"), it.getDouble("x").toFloat(), it.getDouble("y").toFloat(), it.getDouble("size").toFloat(), it.getInt("color"), it.optInt("box", 0), it.optString("font", ""))
        }.filter { it.text.isNotBlank() },
      )
    }

    private fun JSONArray.objects() = (0 until length()).map { getJSONObject(it) }
  }
}
