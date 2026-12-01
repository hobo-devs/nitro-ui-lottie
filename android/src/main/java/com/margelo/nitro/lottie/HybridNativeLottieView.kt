package com.margelo.nitro.lottie

import android.animation.Animator
import android.util.Log
import android.view.View
import android.widget.ImageView
import com.airbnb.lottie.LottieAnimationView
import com.airbnb.lottie.LottieDrawable
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callSync
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState

// Phase 1: sources (json, name), resizeMode, loop, speed, autoPlay, progress and the imperative
// methods work. Every other prop is stored only. Setters store; afterUpdate() applies.
// JavaScript runs on the main Looper, so nothing here posts to another thread.
class HybridNativeLottieView
private constructor(
  private val animationView: LottieAnimationView,
  override val nativeState: ViewState,
) : HybridNativeLottieViewSpec(), NativeView, ViewOperations by nativeState {
  override var sourceName: String? = null
  override var sourceJson: String? = null
  override var sourceURL: String? = null
  override var sourceDotLottieURI: String? = null
  override var resizeMode: LottieResizeMode = LottieResizeMode.CONTAIN
  override var renderMode: LottieRenderMode = LottieRenderMode.AUTOMATIC
  override var imageAssetsFolder: String? = null
  override var progress: Double = 0.0
  override var speed: Double = 1.0
  override var duration: Double? = null
  override var loop: Boolean = true
  override var autoPlay: Boolean = false
  override var enableMergePathsAndroidForKitKatAndAbove: Boolean = false
  override var applyOpacityToLayersAndroid: Boolean = false
  override var enableSafeModeAndroid: Boolean = false
  override var hardwareAccelerationAndroid: Boolean = false
  override var cacheComposition: Boolean = true
  override var colorFilters: Array<LottieColorFilter> = emptyArray()
  override var textFiltersAndroid: Array<LottieTextFilterAndroid> = emptyArray()
  override var textFiltersIOS: Array<LottieTextFilterIOS> = emptyArray()
  override var onAnimationFinish: Callback<(isCancelled: Boolean) -> Unit>? = null
  override var onAnimationFailure: Callback<(error: String) -> Unit>? = null
  override var onAnimationLoaded: Callback<() -> Unit>? = null

  private sealed interface Source {
    data class Json(val value: String) : Source
    data class Name(val value: String) : Source
    data class DotLottie(val value: String) : Source
    data class Url(val value: String) : Source
  }

  private var appliedSource: Source? = null
  private var appliedProgress = 0.0
  private var finishEmittedForRun = false

  init {
    nativeState.bind(this)
    animationView.scaleType = ImageView.ScaleType.FIT_CENTER
    animationView.addAnimatorListener(
      object : Animator.AnimatorListener {
        override fun onAnimationStart(animation: Animator) {
          finishEmittedForRun = false
        }

        override fun onAnimationCancel(animation: Animator) = emitFinish(true)

        override fun onAnimationEnd(animation: Animator) = emitFinish(false)

        override fun onAnimationRepeat(animation: Animator) = Unit
      },
    )
    animationView.setFailureListener { error -> emitFailure(error.message ?: error.toString()) }
    animationView.addLottieOnCompositionLoadedListener {
      applyCompositionDependent()
      val callback = onAnimationLoaded ?: return@addLottieOnCompositionLoadedListener
      report { callback.callSync() }
    }
    animationView.addOnAttachStateChangeListener(
      object : View.OnAttachStateChangeListener {
        override fun onViewAttachedToWindow(view: View) = startAutoPlayIfNeeded()

        override fun onViewDetachedFromWindow(view: View) = Unit
      },
    )
  }

  override fun afterUpdate() {
    nativeState.afterUpdate()
    animationView.scaleType =
      when (resizeMode) {
        LottieResizeMode.COVER -> ImageView.ScaleType.CENTER_CROP
        LottieResizeMode.CONTAIN -> ImageView.ScaleType.FIT_CENTER
        LottieResizeMode.CENTER -> ImageView.ScaleType.CENTER_INSIDE
      }
    animationView.setCacheComposition(cacheComposition)

    val source = pendingSource()
    if (source != appliedSource) {
      appliedSource = source
      load(source)
    } else {
      applyCompositionDependent()
    }
  }

  private fun pendingSource(): Source? {
    sourceJson?.let { return Source.Json(it) }
    sourceName?.let { return Source.Name(it) }
    sourceDotLottieURI?.let { return Source.DotLottie(it) }
    sourceURL?.let { return Source.Url(it) }
    return null
  }

  private fun load(source: Source?) {
    when (source) {
      null -> animationView.clearAnimation()
      // The composition-loaded listener applies the composition-dependent props.
      is Source.Json -> animationView.setAnimationFromJson(source.value, if (cacheComposition) source.value.hashCode().toString() else null)
      is Source.Name -> {
        val name = if (source.value.contains('.')) source.value else "${source.value}.json"
        animationView.setAnimation(name)
      }
      // Phase 2: remote and dotLottie loading.
      is Source.DotLottie, is Source.Url -> emitFailure("URL and dotLottie sources are not implemented yet")
    }
  }

  private fun applyCompositionDependent() {
    if (animationView.composition == null) return
    animationView.repeatCount = if (loop) LottieDrawable.INFINITE else 0
    animationView.speed = speed.toFloat()
    val progressChanged = progress != appliedProgress
    appliedProgress = progress
    if (progressChanged) animationView.progress = progress.toFloat()
    if (autoPlay && (!animationView.isAnimating || progressChanged)) startPlayback()
  }

  private fun startAutoPlayIfNeeded() {
    if (!autoPlay || animationView.composition == null || animationView.isAnimating) return
    startPlayback()
  }

  // resumeAnimation() continues from the current frame, so the progress prop survives the start.
  private fun startPlayback() {
    if (animationView.progress >= 1f) animationView.progress = 0f
    finishEmittedForRun = false
    animationView.resumeAnimation()
  }

  // lottie-android always sends onAnimationEnd after onAnimationCancel; emit once per run.
  private fun emitFinish(isCancelled: Boolean) {
    if (finishEmittedForRun) return
    finishEmittedForRun = true
    val callback = onAnimationFinish ?: return
    report { callback.callSync(isCancelled) }
  }

  private fun emitFailure(message: String) {
    val callback = onAnimationFailure ?: return
    report { callback.callSync(message) }
  }

  private inline fun report(body: () -> Unit) {
    try {
      body()
    } catch (error: Throwable) {
      Log.e(TAG, "A Lottie callback threw.", error)
    }
  }

  override fun play(startFrame: Double?, endFrame: Double?) {
    if (startFrame != null && endFrame != null) {
      animationView.setMinAndMaxFrame(startFrame.toInt(), endFrame.toInt())
    } else {
      val composition = animationView.composition
      if (composition != null) {
        animationView.setMinAndMaxFrame(composition.startFrame.toInt(), composition.endFrame.toInt())
      }
    }
    animationView.playAnimation()
  }

  override fun reset() {
    animationView.cancelAnimation()
    animationView.progress = 0f
    appliedProgress = 0.0
  }

  override fun pause() {
    animationView.pauseAnimation()
    emitFinish(true)
  }

  override fun resume() {
    finishEmittedForRun = false
    animationView.resumeAnimation()
  }

  companion object : HybridNativeLottieViewSpec.Companion {
    private const val TAG = "NitroLottie"

    override fun constructor(): HybridNativeLottieView {
      val view = LottieAnimationView(AndroidHost.context)
      return HybridNativeLottieView(view, ViewState(view))
    }
  }
}
