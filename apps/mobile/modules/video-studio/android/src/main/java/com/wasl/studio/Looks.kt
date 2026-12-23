package com.wasl.studio

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.annotation.OptIn
import androidx.media3.common.Effect
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.BitmapOverlay
import androidx.media3.effect.MatrixTransformation
import androidx.media3.effect.OverlayEffect
import androidx.media3.effect.Presentation
import androidx.media3.effect.RgbMatrix
import androidx.media3.effect.TextureOverlay
import com.facebook.react.common.assets.ReactFontManager
import com.google.common.collect.ImmutableList
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.sin

@OptIn(UnstableApi::class)
object Looks {
  /** Everything visible except the text, which the app draws itself while editing. */
  fun picture(project: Project): List<Effect> = buildList {
    add(Presentation.createForWidthAndHeight(FRAME_WIDTH, FRAME_HEIGHT, if (project.fill) Presentation.LAYOUT_SCALE_TO_FIT_WITH_CROP else Presentation.LAYOUT_SCALE_TO_FIT))
    if (project.mirror) add(MatrixTransformation { Matrix().apply { setScale(-1f, 1f) } })
    motion(project.motion)?.let { add(it) }
    project.matrix?.let { values -> add(object : RgbMatrix { override fun getMatrix(presentationTimeUs: Long, useHdr: Boolean) = values }) }
  }

  private fun motion(name: String): Effect? {
    fun moving(change: Matrix.(seconds: Double) -> Unit) = MatrixTransformation { timeUs -> Matrix().apply { change(timeUs / 1_000_000.0) } }
    return when (name) {
      "zoom" -> moving { t -> val scale = (1.1 - 0.1 * cos(2 * PI * t / 6)).toFloat(); setScale(scale, scale) }
      "pulse" -> moving { t -> val beat = sin(PI * ((t * 2) % 1.0)); val scale = (1 + 0.07 * beat * beat).toFloat(); setScale(scale, scale) }
      "shake" -> moving { t -> setScale(1.08f, 1.08f); postTranslate((0.03 * sin(t * 41)).toFloat(), (0.03 * cos(t * 53)).toFloat()) }
      "swing" -> moving { t ->
        // Rotated in square units, because the frame is taller than it is wide.
        val aspect = FRAME_WIDTH.toFloat() / FRAME_HEIGHT
        setScale(1.14f * aspect, 1.14f); postRotate((3 * sin(2 * PI * t / 3)).toFloat()); postScale(1 / aspect, 1f)
      }
      else -> null
    }
  }

  fun text(context: Context, project: Project): Effect? {
    if (project.labels.isEmpty()) return null
    val bitmap = Bitmap.createBitmap(FRAME_WIDTH, FRAME_HEIGHT, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    for (label in project.labels) draw(context, canvas, label)
    return OverlayEffect(ImmutableList.of<TextureOverlay>(BitmapOverlay.createStaticBitmapOverlay(bitmap)))
  }

  private fun draw(context: Context, canvas: Canvas, label: Label) {
    val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      color = label.color
      textSize = label.size * FRAME_WIDTH
      typeface = runCatching { ReactFontManager.getInstance().getTypeface(label.font, Typeface.NORMAL, context.assets) }.getOrDefault(Typeface.DEFAULT_BOLD)
      if (label.box == 0) setShadowLayer(textSize * 0.12f, 0f, textSize * 0.04f, 0xB0000000.toInt())
    }
    val limit = (FRAME_WIDTH * 0.9f).toInt()
    fun layout(width: Int) = StaticLayout.Builder.obtain(label.text, 0, label.text.length, paint, width).setAlignment(Layout.Alignment.ALIGN_CENTER).setIncludePad(false).build()
    val widest = layout(limit).let { full -> (0 until full.lineCount).maxOf { full.getLineWidth(it) } }
    val width = ceil(widest).toInt().coerceIn(1, limit)
    val text = layout(width)
    val left = label.x * FRAME_WIDTH - width / 2f
    val top = label.y * FRAME_HEIGHT - text.height / 2f
    if (label.box != 0) {
      val pad = paint.textSize * 0.35f
      val box = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = if (label.box == 1) 0xA6000000.toInt() else Color.WHITE }
      canvas.drawRoundRect(RectF(left - pad, top - pad / 2, left + width + pad, top + text.height + pad / 2), pad, pad, box)
    }
    canvas.save()
    canvas.translate(left, top)
    text.draw(canvas)
    canvas.restore()
  }
}
