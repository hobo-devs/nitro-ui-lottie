package com.margelo.nitro.app.perfhud

import android.os.Build
import android.os.Debug
import android.os.Looper
import android.util.Printer
import android.view.Choreographer
import android.view.View
import android.view.ViewGroup
import androidx.recyclerview.widget.RecyclerView
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** Frame intervals, dropped frames and main-thread busy time over one window of time. */
private class FrameWindow(val startNanos: Long, val busyStartNanos: Long) {
  val intervals = ArrayList<Double>()
  var dropped = 0

  fun stats(endNanos: Long, busyEndNanos: Long, refreshRate: Double): FrameStats {
    val duration = max(endNanos - startNanos, 1_000_000L) / 1e9
    val sorted = intervals.sorted()
    fun percentile(p: Double): Double {
      if (sorted.isEmpty()) return 0.0
      val index = min(sorted.size - 1, ((sorted.size - 1) * p).roundToInt())
      return sorted[index]
    }
    return FrameStats(
      durationMs = duration * 1000,
      refreshRate = refreshRate,
      frames = intervals.size.toDouble(),
      fps = intervals.size / duration,
      droppedFrames = dropped.toDouble(),
      p50FrameMs = percentile(0.5),
      p95FrameMs = percentile(0.95),
      maxFrameMs = sorted.lastOrNull() ?: 0.0,
      mainThreadBusyPercent = min(100.0, (busyEndNanos - busyStartNanos) / 1e9 / duration * 100),
    )
  }
}

/**
 * One monitor for the process. Everything except the memory sampler runs on the main thread. All
 * times are System.nanoTime(), the clock of Choreographer frame times, which stops in deep sleep.
 */
private object PerfMonitor : Choreographer.FrameCallback {
  private var users = 0
  private var running = false
  private var lastFrameNanos = 0L
  private var second: FrameWindow? = null
  var lastSecond = FrameWindow(0, 0).stats(1_000_000_000L, 0, 60.0)
    private set
  private var recording: FrameWindow? = null
  private var memoryAtRecordingStart = 0.0

  private var busyTotalNanos = 0L
  private var busySinceNanos = 0L

  // Main Looper message logging: ">>>>> Dispatching" before a message, "<<<<< Finished" after it.
  private val busyPrinter = Printer { line ->
    val now = System.nanoTime()
    if (line.startsWith(">")) {
      busySinceNanos = now
    } else if (busySinceNanos != 0L) {
      busyTotalNanos += now - busySinceNanos
      busySinceNanos = 0L
    }
  }

  private var memorySampler: ScheduledExecutorService? = null
  @Volatile var latestMemoryMB = 0.0
    private set

  private var scrollTarget: RecyclerView? = null
  private var scrollSpeedPx = 0.0
  private var scrollRemainderPx = 0.0
  private var scrollDistancePx = 0.0

  val isAutoScrolling: Boolean
    get() = scrollTarget != null

  var refreshRate = 60.0
    private set

  private fun readRefreshRate(): Double {
    val activity = AndroidHost.activity
    val display = if (Build.VERSION.SDK_INT >= 30) activity.display else null
    @Suppress("DEPRECATION")
      return (display ?: activity.windowManager.defaultDisplay).refreshRate.toDouble()
  }

  private val density: Float
    get() = AndroidHost.activity.resources.displayMetrics.density

  fun start() {
    users++
    if (running) return
    running = true
    refreshRate = readRefreshRate()
    lastFrameNanos = 0L
    Looper.getMainLooper().setMessageLogging(busyPrinter)
    second = FrameWindow(System.nanoTime(), busyNow())
    Choreographer.getInstance().postFrameCallback(this)
    latestMemoryMB = readMemoryMB()
    memorySampler = Executors.newSingleThreadScheduledExecutor().also {
      it.scheduleWithFixedDelay({ latestMemoryMB = readMemoryMB() }, 1, 1, TimeUnit.SECONDS)
    }
  }

  fun stop() {
    users = max(0, users - 1)
    if (users > 0 || !running) return
    running = false
    Choreographer.getInstance().removeFrameCallback(this)
    Looper.getMainLooper().setMessageLogging(null)
    busySinceNanos = 0L
    second = null
    memorySampler?.shutdownNow()
    memorySampler = null
    stopAutoScroll()
  }

  private fun busyNow(): Long {
    val since = busySinceNanos
    return busyTotalNanos + if (since != 0L) System.nanoTime() - since else 0L
  }

  override fun doFrame(frameTimeNanos: Long) {
    if (!running) return
    Choreographer.getInstance().postFrameCallback(this)
    val last = lastFrameNanos
    lastFrameNanos = frameTimeNanos
    if (last == 0L) return
    val intervalMs = (frameTimeNanos - last) / 1e6
    val rate = refreshRate
    val missed = max(0, (intervalMs / (1000 / rate)).roundToInt() - 1)
    second?.let {
      it.intervals.add(intervalMs)
      it.dropped += missed
    }
    recording?.let {
      it.intervals.add(intervalMs)
      it.dropped += missed
    }
    val current = second
    if (current != null && frameTimeNanos - current.startNanos >= 1_000_000_000L) {
      lastSecond = current.stats(frameTimeNanos, busyNow(), rate)
      second = FrameWindow(frameTimeNanos, busyNow())
    }
    scroll(intervalMs)
  }

  fun startRecording() {
    start()
    memoryAtRecordingStart = readMemoryMB()
    recording = FrameWindow(System.nanoTime(), busyNow())
  }

  fun stopRecording(): RecordingStats {
    val window = recording
    if (window == null) {
      val now = System.nanoTime()
      return RecordingStats(FrameWindow(now, busyNow()).stats(now, busyNow(), refreshRate), 0.0, 0.0)
    }
    recording = null
    val frames = window.stats(System.nanoTime(), busyNow(), refreshRate)
    val result = RecordingStats(frames, memoryAtRecordingStart, readMemoryMB())
    stop()
    return result
  }

  // ---- Auto-scroll ----

  fun startAutoScroll(pointsPerSecond: Double): Boolean {
    val list = findList() ?: return false
    if (scrollTarget == null) start()
    scrollTarget = list
    scrollSpeedPx = pointsPerSecond * density
    scrollRemainderPx = 0.0
    scrollDistancePx = 0.0
    return true
  }

  fun stopAutoScroll(): Double {
    val distance = scrollDistancePx / density
    if (scrollTarget == null) return distance
    scrollTarget = null
    stop()
    return distance
  }

  private fun scroll(intervalMs: Double) {
    val list = scrollTarget ?: return
    if (!list.isAttachedToWindow || !list.canScrollVertically(1)) {
      stopAutoScroll()
      return
    }
    scrollRemainderPx += scrollSpeedPx * intervalMs / 1000
    val step = scrollRemainderPx.toInt()
    if (step == 0) return
    scrollRemainderPx -= step
    scrollDistancePx += step
    list.scrollBy(0, step)
  }

  fun scrollListToTop(): Boolean {
    val list = findList() ?: return false
    list.scrollToPosition(0)
    return true
  }

  /** The shown `RecyclerView` with the largest on-screen area. */
  private fun findList(): RecyclerView? {
    var best: RecyclerView? = null
    var bestArea = 0L
    val rect = android.graphics.Rect()
    fun visit(view: View) {
      if (!view.isShown) return
      if (view is RecyclerView && view.getGlobalVisibleRect(rect)) {
        val area = rect.width().toLong() * rect.height()
        if (area > bestArea) {
          best = view
          bestArea = area
        }
      }
      if (view is ViewGroup) for (index in 0 until view.childCount) visit(view.getChildAt(index))
    }
    visit(AndroidHost.activity.window.decorView)
    return best
  }

  /** Proportional set size of this process, in MB. Takes some milliseconds. */
  fun readMemoryMB(): Double = Debug.getPss() / 1024.0
}

class HybridPerfHud : HybridPerfHudSpec() {
  private var started = 0

  override val isAutoScrolling: Boolean
    get() = PerfMonitor.isAutoScrolling

  // Unattended runs are iOS only: the Android device tools can drive the app.
  override val autoRunPlan: String?
    get() = null

  override fun start() {
    started++
    PerfMonitor.start()
  }

  override fun stop() {
    if (started == 0) return
    started--
    PerfMonitor.stop()
  }

  override fun sample() = HudSample(PerfMonitor.lastSecond, PerfMonitor.latestMemoryMB)

  override fun startRecording() = PerfMonitor.startRecording()

  override fun stopRecording() = PerfMonitor.stopRecording()

  override fun memoryMB() = PerfMonitor.readMemoryMB()

  override fun startAutoScroll(pointsPerSecond: Double) = PerfMonitor.startAutoScroll(pointsPerSecond)

  override fun stopAutoScroll() = PerfMonitor.stopAutoScroll()

  override fun scrollListToTop() = PerfMonitor.scrollListToTop()

  companion object : HybridPerfHudSpec.Companion {
    override fun constructor() = HybridPerfHud()
  }
}
