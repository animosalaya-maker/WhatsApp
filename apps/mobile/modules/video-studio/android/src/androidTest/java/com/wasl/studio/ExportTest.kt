package com.wasl.studio

import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.MediaExtractor
import android.media.MediaFormat
import android.net.Uri
import android.util.Base64
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** Runs real exports on a device. The sample clips are made by the build. */
@RunWith(AndroidJUnit4::class)
class ExportTest {
  private val instrumentation = InstrumentationRegistry.getInstrumentation()
  private val context = instrumentation.targetContext

  private fun sample(name: String): String {
    val file = File(context.cacheDir, name)
    instrumentation.context.assets.open(name).use { input -> file.outputStream().use { input.copyTo(it) } }
    return Uri.fromFile(file).toString()
  }

  private fun export(json: String): String {
    val latch = CountDownLatch(1)
    var file: File? = null
    var problem: Exception? = null
    instrumentation.runOnMainSync {
      Exporter(context).start(Project.parse(json), {}, { file = it; latch.countDown() }, { problem = it; latch.countDown() }, { latch.countDown() })
    }
    assertTrue("The export did not finish", latch.await(240, TimeUnit.SECONDS))
    problem?.let { throw AssertionError("Export failed", it) }
    return Uri.fromFile(file!!).toString()
  }

  private fun picture(uri: String, ms: Double, name: String) = BitmapFactory.decodeFile(Uri.parse(Media.frames(context, uri, listOf(ms), 640, true).single()).path!!).also {
    val small = File(Uri.parse(Media.frames(context, uri, listOf(ms), 320, true).single()).path!!).readBytes()
    Base64.encodeToString(small, Base64.NO_WRAP).chunked(3000).forEachIndexed { index, part -> Log.i("WASLFRAME", "$name $index $part") }
  }

  private fun tracks(uri: String): List<MediaFormat> {
    val reader = MediaExtractor()
    reader.setDataSource(context, Uri.parse(uri), null)
    return (0 until reader.trackCount).map { reader.getTrackFormat(it) }.also { reader.release() }
  }

  /** Loudest sample of a part of the sound. */
  private fun loudness(uri: String, fromMs: Long, toMs: Long): Int {
    val reader = MediaExtractor()
    reader.setDataSource(context, Uri.parse(uri), null)
    val index = (0 until reader.trackCount).first { reader.getTrackFormat(it).getString(MediaFormat.KEY_MIME)!!.startsWith("audio/") }
    reader.selectTrack(index)
    val format = reader.getTrackFormat(index)
    val codec = android.media.MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME)!!)
    codec.configure(format, null, null, 0); codec.start()
    val info = android.media.MediaCodec.BufferInfo()
    var peak = 0; var fed = false
    while (true) {
      if (!fed) codec.dequeueInputBuffer(10_000).takeIf { it >= 0 }?.let { slot ->
        val size = reader.readSampleData(codec.getInputBuffer(slot)!!, 0)
        if (size < 0) { codec.queueInputBuffer(slot, 0, 0, 0, android.media.MediaCodec.BUFFER_FLAG_END_OF_STREAM); fed = true }
        else { codec.queueInputBuffer(slot, 0, size, reader.sampleTime, 0); reader.advance() }
      }
      val slot = codec.dequeueOutputBuffer(info, 10_000)
      if (slot >= 0) {
        val data = codec.getOutputBuffer(slot)!!.order(java.nio.ByteOrder.nativeOrder()).asShortBuffer()
        if (info.presentationTimeUs / 1000 in fromMs..toMs) for (i in 0 until info.size / 2) peak = maxOf(peak, kotlin.math.abs(data.get(i).toInt()))
        codec.releaseOutputBuffer(slot, false)
        if (info.flags and android.media.MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) break
      }
    }
    codec.release(); reader.release()
    return peak
  }

  private fun near(expected: Int, actual: Int, name: String) {
    val far = maxOf(kotlin.math.abs(Color.red(expected) - Color.red(actual)), kotlin.math.abs(Color.green(expected) - Color.green(actual)), kotlin.math.abs(Color.blue(expected) - Color.blue(actual)))
    assertTrue("$name: expected ${Integer.toHexString(expected)} but was ${Integer.toHexString(actual)}", far < 45)
  }

  @Test fun joinsClipsWithAndWithoutSoundAndAddsText() {
    // "wide" is red on its left half and blue on its right, with sound. "tall" is green, upright and silent.
    val result = export("""{"clips":[{"uri":"${sample("tall.mp4")}","startMs":500,"endMs":2000},{"uri":"${sample("wide.mp4")}","startMs":1000,"endMs":3000}],
      "fill":false,"labels":[{"text":"مرحبا WASL","x":0.5,"y":0.2,"size":0.1,"color":-1,"box":1,"font":""}]}""")
    val info = Media.probe(context, result)
    assertEquals(FRAME_WIDTH.toDouble(), info["width"]); assertEquals(FRAME_HEIGHT.toDouble(), info["height"])
    assertEquals(3500.0, info["durationMs"] as Double, 150.0)
    assertEquals(setOf("video/avc", "audio/mp4a-latm"), tracks(result).map { it.getString(MediaFormat.KEY_MIME) }.toSet())
    val first = picture(result, 700.0, "join1")
    near(Color.GREEN, first.getPixel(first.width / 2, first.height * 3 / 4), "first clip")
    val second = picture(result, 2500.0, "join2")
    near(Color.RED, second.getPixel(second.width / 4, second.height / 2), "left of the second clip")
    near(Color.BLUE, second.getPixel(second.width * 3 / 4, second.height / 2), "right of the second clip")
    near(Color.BLACK, second.getPixel(second.width / 2, second.height * 9 / 10), "bars around a wide clip")
    val bright = (0 until second.width).flatMap { x -> (second.height * 15 / 100 until second.height / 4).map { y -> second.getPixel(x, y) } }.count { Color.red(it) > 200 && Color.green(it) > 200 && Color.blue(it) > 200 }
    assertTrue("The text is missing", bright > 100)
    assertTrue("The silent clip must stay silent", loudness(result, 200, 1200) < 300)
    assertTrue("The second clip has lost its sound", loudness(result, 2000, 3200) > 3000)
  }

  @Test fun appliesSpeedMirrorColourMotionAndMusic() {
    val grey = "[0.2126,0.2126,0.2126,0, 0.7152,0.7152,0.7152,0, 0.0722,0.0722,0.0722,0, 0,0,0,1]"
    val wide = sample("wide.mp4")
    val fast = export("""{"clips":[{"uri":"$wide","startMs":0,"endMs":4000}],"speed":2,"volume":0,"mirror":true,"fill":true,"music":{"uri":"${sample("music.mp3")}","startMs":200,"durationMs":1000,"volume":0.8}}""")
    assertEquals(2000.0, Media.probe(context, fast)["durationMs"] as Double, 150.0)
    val turned = picture(fast, 1000.0, "mirror")
    near(Color.BLUE, turned.getPixel(turned.width / 8, turned.height / 2), "mirrored left")
    near(Color.RED, turned.getPixel(turned.width * 7 / 8, turned.height / 2), "mirrored right")
    assertTrue("The short music must repeat until the end", loudness(fast, 1500, 1900) > 2000)
    val slowed = export("""{"clips":[{"uri":"$wide","startMs":0,"endMs":1000},{"uri":"${sample("tall.mp4")}","startMs":0,"endMs":500}],"speed":0.5,"music":{"uri":"${sample("music.mp3")}","startMs":0,"durationMs":1000,"volume":1}}""")
    assertEquals(3000.0, Media.probe(context, slowed)["durationMs"] as Double, 150.0)
    val plain = export("""{"clips":[{"uri":"$wide","startMs":0,"endMs":1500}],"motion":"swing","matrix":$grey}""")
    val pixel = picture(plain, 700.0, "grey").let { it.getPixel(it.width / 4, it.height / 2) }
    assertTrue("Not grey: ${Integer.toHexString(pixel)}", maxOf(Color.red(pixel), Color.green(pixel), Color.blue(pixel)) - minOf(Color.red(pixel), Color.green(pixel), Color.blue(pixel)) < 14)
    val slow = export("""{"clips":[{"uri":"$wide","startMs":0,"endMs":1000}],"speed":0.5}""")
    assertEquals(2000.0, Media.probe(context, slow)["durationMs"] as Double, 150.0)
  }
}
