package com.margelo.nitro.lottie

import android.content.pm.ApplicationInfo
import android.graphics.Rect
import com.margelo.nitro.renderer.AndroidHost
import java.lang.ref.WeakReference

/**
 * Debug-only counters (ADR 0018). Only the main thread reads or changes them. When the app is not
 * debuggable, [enabled] is `false` and every function returns at once.
 */
internal object LottieDebugCounters {
  val enabled: Boolean by lazy {
    (AndroidHost.context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
  }

  private val views = ArrayList<WeakReference<HybridNativeLottieView>>()
  private var compactAt = 64
  // Android parses every cache miss in LottieCompositionFactory's background executor, so these two
  // stay zero (ADR 0018).
  var mainThreadLoads = 0
  var mainThreadLoadMs = 0.0
  var backgroundLoads = 0
  var cacheHits = 0
  var compositionsShown = 0
  var failures = 0
  var loadsAbandoned = 0
  var staleResultsDropped = 0

  fun register(view: HybridNativeLottieView) {
    if (!enabled) return
    views.add(WeakReference(view))
    // Compact now and then, so registering stays cheap while many views come and go.
    if (views.size >= compactAt) {
      views.removeAll { it.get() == null }
      compactAt = maxOf(64, views.size * 2)
    }
  }

  fun stats(): LottieDebugStats {
    var alive = 0
    var inWindow = 0
    var visible = 0
    var playing = 0
    var playingNotVisible = 0
    if (enabled) {
      views.removeAll { it.get() == null }
      val rect = Rect()
      for (reference in views) {
        val view = reference.get()?.animationViewForDebug ?: continue
        alive++
        if (view.isAttachedToWindow) inWindow++
        val isVisible = view.isAttachedToWindow && view.isShown && view.getGlobalVisibleRect(rect)
        if (isVisible) visible++
        if (view.isAnimating) {
          playing++
          if (!isVisible) playingNotVisible++
        }
      }
    }
    return LottieDebugStats(
      viewsAlive = alive.toDouble(),
      viewsInWindow = inWindow.toDouble(),
      viewsVisible = visible.toDouble(),
      viewsPlaying = playing.toDouble(),
      viewsPlayingNotVisible = playingNotVisible.toDouble(),
      mainThreadLoads = mainThreadLoads.toDouble(),
      mainThreadLoadMs = mainThreadLoadMs,
      backgroundLoads = backgroundLoads.toDouble(),
      cacheHits = cacheHits.toDouble(),
      compositionsShown = compositionsShown.toDouble(),
      failures = failures.toDouble(),
      loadsAbandoned = loadsAbandoned.toDouble(),
      staleResultsDropped = staleResultsDropped.toDouble(),
    )
  }

  fun reset() {
    mainThreadLoads = 0
    mainThreadLoadMs = 0.0
    backgroundLoads = 0
    cacheHits = 0
    compositionsShown = 0
    failures = 0
    loadsAbandoned = 0
    staleResultsDropped = 0
  }
}

class HybridLottieDebug : HybridLottieDebugSpec() {
  override val isEnabled: Boolean
    get() = LottieDebugCounters.enabled

  override fun getStats(): LottieDebugStats = LottieDebugCounters.stats()

  override fun resetCounters() = LottieDebugCounters.reset()

  companion object : HybridLottieDebugSpec.Companion {
    override fun constructor() = HybridLottieDebug()
  }
}
