package com.margelo.nitro.lottie

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.content.res.AssetManager
import android.graphics.ColorFilter
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.view.View
import android.widget.ImageView
import com.airbnb.lottie.FontAssetDelegate
import com.airbnb.lottie.LottieAnimationView
import com.airbnb.lottie.LottieComposition
import com.airbnb.lottie.LottieCompositionFactory
import com.airbnb.lottie.LottieDrawable
import com.airbnb.lottie.LottieFeatureFlag
import com.airbnb.lottie.LottieListener
import com.airbnb.lottie.LottieProperty
import com.airbnb.lottie.LottieTask
import com.airbnb.lottie.RenderMode
import com.airbnb.lottie.SimpleColorFilter
import com.airbnb.lottie.TextDelegate
import com.airbnb.lottie.model.KeyPath
import com.airbnb.lottie.value.LottieValueCallback
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.renderer.AndroidHost
import com.margelo.nitro.renderer.NativeView
import com.margelo.nitro.renderer.ViewOperations
import com.margelo.nitro.renderer.ViewState
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.util.zip.ZipInputStream
import kotlin.math.abs

// The contract is the doc comment in src/specs/NativeLottieView.nitro.ts (ADRs 0014, 0015, 0016).
// Everything runs on the main Looper: setters store, afterUpdate() applies, methods act at once.
// Only a composition cache miss parses off the main thread, inside LottieCompositionFactory.
class HybridNativeLottieView
private constructor(
  private val animationView: LottieAnimationView,
  override val nativeState: ViewState,
) : HybridNativeLottieViewSpec(), NativeView, ViewOperations by nativeState {
  override var sourceName: String? = null
    set(value) {
      if (field != value) sourceDirty = true
      field = value
    }
  override var sourceJson: String? = null
    set(value) {
      // String.equals checks identity first; the wrapper sends the same string while unchanged.
      if (field != value) sourceDirty = true
      field = value
    }
  override var sourceURL: String? = null
    set(value) {
      if (field != value) sourceDirty = true
      field = value
    }
  override var sourceDotLottieURI: String? = null
    set(value) {
      if (field != value) sourceDirty = true
      field = value
    }
  // A change reloads like a source change, also with the same source (spec "Sources and list reuse").
  override var recyclingKey: String? = null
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
    set(value) {
      field = value
      colorFiltersDirty = true
    }
  override var textFiltersAndroid: Array<LottieTextFilterAndroid> = emptyArray()
    set(value) {
      field = value
      textFiltersDirty = true
    }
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

  /** A start that waits for a window and a composition (the one start path). */
  private sealed interface Start {
    data class Range(val startFrame: Double, val endFrame: Double) : Start

    data object Whole : Start

    data object Resume : Start

    data object AutoPlay : Start
  }

  private enum class Direction { FROM_SPEED, FORWARD, BACKWARD }

  // Sources and loading. A dirty flag gates the compare, so an unchanged JSON string costs nothing.
  private var sourceDirty = false
  private var appliedSource: Source? = null
  private var previousRecyclingKey: String? = null
  private var loadGeneration = 0L
  private var loadTask: LottieTask<LottieComposition>? = null
  private var loadSuccess: LottieListener<LottieComposition>? = null
  private var loadFailure: LottieListener<Throwable>? = null

  // Playback.
  private var pendingStart: Start? = null
  private var runInFlight = false
  private var direction = Direction.FROM_SPEED
  /** The range of the last play(start, end), which only resume() uses (spec "Stored range"). */
  private var storedRange: Start.Range? = null
  private var previousProgress = 0.0
  private var previousAutoPlay = false

  // Applied values of props that are costly or stateful to set again.
  private var appliedScaleType: ImageView.ScaleType? = null
  private var appliedRenderMode: RenderMode? = null
  private var appliedLayerType = -1
  private var appliedMergePaths = false
  private var colorFiltersDirty = false
  private var textFiltersDirty = false
  private var desiredColorFilters: List<Pair<KeyPath, Int>> = emptyList()
  private var installedColorKeyPaths: List<KeyPath> = emptyList()
  private var colorFiltersNeedInstall = false
  private var textDelegateSet = false

  private val animatorListener =
    object : AnimatorListenerAdapter() {
      // Every cancel is followed by an end. Our own cancels clear runInFlight first, so only a
      // natural end of a run we started reaches the callback.
      override fun onAnimationEnd(animation: Animator) {
        if (!runInFlight) return
        runInFlight = false
        emitFinish(false)
      }
    }

  // Window exit and entry. LottieDrawable.setVisible(false), called by ImageView's
  // onVisibilityAggregated on detach, pauses a running animator and resumes it on attach, without
  // cancel or end events. Entry only runs pendingStart (ADR 0016).
  private val attachListener =
    object : View.OnAttachStateChangeListener {
      override fun onViewAttachedToWindow(view: View) = runPendingStartIfReady()

      // View only aggregates visibility on detach when the view is shown at that moment. A view
      // removed under a hidden ancestor (the screen of a popped navigation fragment) keeps a visible
      // drawable, and its animator keeps running off-window. Hide the drawable here instead: lottie
      // then pauses and records the restore, and the next aggregated visibility resumes it.
      override fun onViewDetachedFromWindow(view: View) {
        val drawable = animationView.drawable ?: return
        if (drawable.isVisible) drawable.setVisible(false, false)
      }
    }

  init {
    nativeState.bind(this)
    animationView.scaleType = ImageView.ScaleType.FIT_CENTER
    animationView.addAnimatorListener(animatorListener)
    animationView.addOnAttachStateChangeListener(attachListener)
    animationView.setFontAssetDelegate(AssetOrSystemFonts.delegate(animationView.context.assets))
    LottieDebugCounters.register(this)
  }

  /** The Lottie view, for the debug counters only (ADR 0018). */
  internal val animationViewForDebug: LottieAnimationView
    get() = animationView

  override fun afterUpdate() {
    nativeState.afterUpdate()
    applyIndependentProps()

    val progressChanged = progress != previousProgress
    val autoPlayTurnedOn = autoPlay && !previousAutoPlay
    previousProgress = progress
    previousAutoPlay = autoPlay

    val keyChanged = recyclingKey != previousRecyclingKey
    previousRecyclingKey = recyclingKey
    if (sourceDirty || keyChanged) {
      sourceDirty = false
      // A change of a source prop that the precedence does not select changes nothing.
      val source = currentSource()
      if (keyChanged || source != appliedSource) {
        appliedSource = source
        // A cache hit loads synchronously and applies the composition-dependent props from there.
        changeSource(source)
        return
      }
    }
    // With autoPlay a progress change requests a start instead (below).
    if (progressChanged && !autoPlay) seek()
    if (animationView.composition == null) return
    applyCompositionDependent()
    if (autoPlay && (progressChanged || autoPlayTurnedOn)) requestStart(Start.AutoPlay)
  }

  // ---- Props ----

  private fun applyIndependentProps() {
    val scaleType =
      when (resizeMode) {
        LottieResizeMode.COVER -> ImageView.ScaleType.CENTER_CROP
        LottieResizeMode.CONTAIN -> ImageView.ScaleType.FIT_CENTER
        LottieResizeMode.CENTER -> ImageView.ScaleType.CENTER
      }
    if (scaleType != appliedScaleType) {
      animationView.scaleType = scaleType
      appliedScaleType = scaleType
    }

    val nativeRenderMode =
      when (renderMode) {
        LottieRenderMode.AUTOMATIC -> RenderMode.AUTOMATIC
        LottieRenderMode.HARDWARE -> RenderMode.HARDWARE
        LottieRenderMode.SOFTWARE -> RenderMode.SOFTWARE
      }
    if (nativeRenderMode != appliedRenderMode) {
      animationView.renderMode = nativeRenderMode
      appliedRenderMode = nativeRenderMode
    }

    // `false` keeps the view's default (no layer), which is what v7 did when the prop was absent.
    val layerType = if (hardwareAccelerationAndroid) View.LAYER_TYPE_HARDWARE else View.LAYER_TYPE_NONE
    if (layerType != appliedLayerType) {
      animationView.setLayerType(layerType, null)
      appliedLayerType = layerType
    }

    if (enableMergePathsAndroidForKitKatAndAbove != appliedMergePaths) {
      appliedMergePaths = enableMergePathsAndroidForKitKatAndAbove
      // A change rebuilds the composition layers, which drops their value callbacks.
      animationView.enableFeatureFlag(LottieFeatureFlag.MergePathsApi19, appliedMergePaths)
      installedColorKeyPaths = emptyList()
      colorFiltersNeedInstall = true
    }
    animationView.setApplyingOpacityToLayersEnabled(applyOpacityToLayersAndroid)
    animationView.setSafeMode(enableSafeModeAndroid)
    // Read when the image asset manager is created, after a composition is set.
    animationView.imageAssetsFolder = imageAssetsFolder

    if (textFiltersDirty) {
      textFiltersDirty = false
      applyTextFilters()
    }
    if (colorFiltersDirty) {
      colorFiltersDirty = false
      resolveColorFilters()
      colorFiltersNeedInstall = true
    }
  }

  // An empty array sets no delegate: any delegate switches text from glyphs to font rendering.
  private fun applyTextFilters() {
    if (textFiltersAndroid.isEmpty()) {
      if (!textDelegateSet) return
      animationView.setTextDelegate(null)
      textDelegateSet = false
    } else {
      val delegate = TextDelegate(animationView)
      for (filter in textFiltersAndroid) delegate.setText(filter.find, filter.replace)
      animationView.setTextDelegate(delegate)
      textDelegateSet = true
    }
    animationView.invalidate()
  }

  /** Converts the prop once per change and reports the entries whose color JS could not resolve. */
  private fun resolveColorFilters() {
    val resolved = ArrayList<Pair<KeyPath, Int>>(colorFilters.size)
    for (filter in colorFilters) {
      val argb = rgbaToArgb(filter.color)
      if (argb == null) {
        emitFailure("Could not resolve the colorFilters color for keypath \"${filter.keypath}\".")
        continue
      }
      // Every layer below the keypath. Lottie never resolves a globstar followed by another
      // globstar, so `**` gets no second one (v7 built `**.**`, which matched nothing).
      val keys = filter.keypath.split('.').filter { it.isNotEmpty() }.toMutableList()
      if (keys.lastOrNull() != "**") keys.add("**")
      resolved.add(KeyPath(*keys.toTypedArray()) to argb)
    }
    desiredColorFilters = resolved
  }

  private fun installColorFiltersIfNeeded() {
    if (!colorFiltersNeedInstall) return
    colorFiltersNeedInstall = false
    val desiredKeyPaths = desiredColorFilters.map { it.first }
    // Not clearValueCallback(): lottie 6.7.1 then stops setting the paint's filter and the old tint
    // stays. A callback with a null value sets `paint.setColorFilter(null)` on every draw.
    for (keyPath in installedColorKeyPaths) {
      if (keyPath !in desiredKeyPaths) {
        animationView.addValueCallback(keyPath, LottieProperty.COLOR_FILTER, LottieValueCallback<ColorFilter>(null))
      }
    }
    for ((keyPath, argb) in desiredColorFilters) {
      animationView.addValueCallback(keyPath, LottieProperty.COLOR_FILTER, LottieValueCallback(SimpleColorFilter(argb)))
    }
    installedColorKeyPaths = desiredKeyPaths
  }

  /** Composition-dependent props. Call only with a composition, so lottie queues nothing. */
  private fun applyCompositionDependent() {
    animationView.repeatCount = if (loop) LottieDrawable.INFINITE else 0
    applySpeed()
    installColorFiltersIfNeeded()
  }

  /**
   * Goes to `value` of the whole composition. The min and max frames of an earlier range run stay
   * on the animator and clamp every seek, so restore the full range first. Call only with a
   * composition: without one, lottie queues both calls and runs them on the next composition.
   */
  private fun seekWhole(value: Float) {
    animationView.setMinAndMaxProgress(0f, 1f)
    animationView.progress = value
  }

  private fun effectiveSpeed(composition: LottieComposition): Float {
    val duration = duration ?: return speed.toFloat()
    return (composition.duration / duration).toFloat()
  }

  /** A range run keeps its direction; otherwise the sign of the effective speed sets it. */
  private fun applySpeed() {
    val composition = animationView.composition ?: return
    val value = effectiveSpeed(composition)
    animationView.speed =
      when (direction) {
        Direction.FROM_SPEED -> value
        Direction.FORWARD -> abs(value)
        Direction.BACKWARD -> -abs(value)
      }
  }

  // ---- Sources ----

  private fun currentSource(): Source? {
    sourceJson?.let { return Source.Json(it) }
    sourceName?.let { return Source.Name(it) }
    sourceDotLottieURI?.let { return Source.DotLottie(it) }
    sourceURL?.let { return Source.Url(it) }
    return null
  }

  private fun changeSource(source: Source?) {
    loadGeneration++
    pendingStart = null
    // Ends the run without onAnimationFinish: the cancel below finds runInFlight false.
    runInFlight = false
    direction = Direction.FROM_SPEED
    storedRange = null
    if (loadTask != null && LottieDebugCounters.enabled) LottieDebugCounters.loadsAbandoned++
    cancelLoad()
    // cancelAnimation() also resets the drawable's restore-on-visible for a suspended run, which
    // clearComposition() alone keeps when the animator is paused.
    animationView.cancelAnimation()
    (animationView.drawable as? LottieDrawable)?.clearComposition()
    installedColorKeyPaths = emptyList()
    colorFiltersNeedInstall = true
    if (source == null) return

    val generation = loadGeneration
    val task =
      try {
        createTask(source)
      } catch (error: Exception) {
        emitFailure("Could not load ${describe(source)}: ${error.message ?: error}")
        return
      }
    // A result counts only while its task is the current load. LottieTask.addListener() calls a
    // listener at once when the task already has a result, then adds it to the task. A task that
    // finished on its executor just before addListener() has also posted a notification to the
    // main thread, which then calls the same listener a second time. The `loadTask === task` check
    // drops that second call: the first one cleared `loadTask`.
    val success = LottieListener<LottieComposition> { composition ->
      if (generation == loadGeneration && loadTask === task) onCompositionLoaded(composition) else countStaleResult()
    }
    val failure = LottieListener<Throwable> { error ->
      if (generation == loadGeneration && loadTask === task) {
        cancelLoad()
        emitFailure("Could not load ${describe(source)}: ${error.message ?: error}")
      } else {
        countStaleResult()
      }
    }
    // Store first: on a finished task, addListener calls the listener before it returns.
    loadTask = task
    loadSuccess = success
    loadFailure = failure
    task.addListener(success)
    if (loadTask === task) task.addFailureListener(failure)
    // A finished task called a listener inside add*Listener(), which cleared loadTask, and then
    // added it. Remove both, so the task holds no listener of this view.
    if (loadTask !== task) {
      task.removeListener(success)
      task.removeFailureListener(failure)
    }
    if (LottieDebugCounters.enabled) {
      // A task that finished inside addListener was a cache hit; any other one loads in the background.
      if (loadTask === task) LottieDebugCounters.backgroundLoads++ else LottieDebugCounters.cacheHits++
    }
  }

  private fun countStaleResult() {
    if (LottieDebugCounters.enabled) LottieDebugCounters.staleResultsDropped++
  }

  private fun createTask(source: Source): LottieTask<LottieComposition> {
    val context = animationView.context
    val cache = cacheComposition
    return when (source) {
      is Source.Json -> LottieCompositionFactory.fromJsonString(source.value, if (cache) source.value else null)
      is Source.Name -> {
        val name = assetName(source.value)
        LottieCompositionFactory.fromAsset(context, name, if (cache) name else null)
      }
      is Source.Url -> fromLocation(source.value, archive = false)
      is Source.DotLottie -> fromLocation(source.value, archive = true)
    }
  }

  /** http(s) loads through lottie's network fetcher; `file://` and absolute paths are files; other scheme-less paths are assets. */
  private fun fromLocation(location: String, archive: Boolean): LottieTask<LottieComposition> {
    val context = animationView.context
    val key = if (cacheComposition) location else null
    val scheme = Uri.parse(location).scheme?.lowercase()
    return when {
      scheme == "http" || scheme == "https" -> LottieCompositionFactory.fromUrl(context, location, key)
      scheme == "file" || (scheme == null && location.startsWith("/")) -> {
        val path = if (scheme == "file") Uri.parse(location).path ?: location else location
        // Both factory calls close the stream, also on a cache hit, which then did no file I/O.
        // A miss opens the file on lottie's executor, not on the main thread.
        val stream = FileOnFirstRead(File(path))
        if (archive) LottieCompositionFactory.fromZipStream(context, ZipInputStream(stream), key)
        else LottieCompositionFactory.fromJsonInputStream(stream, key)
      }
      scheme == null -> {
        val name = assetName(location)
        LottieCompositionFactory.fromAsset(context, name, if (cacheComposition) name else null)
      }
      else -> throw IllegalArgumentException("Unsupported URL scheme \"$scheme\"")
    }
  }

  private fun assetName(name: String): String = if (name.contains('.')) name else "$name.json"

  private fun describe(source: Source): String =
    when (source) {
      is Source.Json -> "the animation JSON"
      is Source.Name -> "asset \"${assetName(source.value)}\""
      is Source.Url -> "URL \"${source.value}\""
      is Source.DotLottie -> "dotLottie \"${source.value}\""
    }

  /** Removes our listeners from the current task. A task can be shared by several views. */
  private fun cancelLoad() {
    val task = loadTask ?: return
    loadSuccess?.let(task::removeListener)
    loadFailure?.let(task::removeFailureListener)
    loadTask = null
    loadSuccess = null
    loadFailure = null
  }

  private fun onCompositionLoaded(composition: LottieComposition) {
    cancelLoad()
    animationView.setComposition(composition)
    applyCompositionDependent()
    // The animator keeps the previous frame across compositions: always seek to `progress`.
    seekWhole(progress.toFloat())
    // An explicit start that waited for this load wins over autoPlay.
    if (autoPlay && pendingStart == null) requestStart(Start.AutoPlay) else runPendingStartIfReady()
    // A start above can emit nothing, so the generation is still the one that loaded.
    if (LottieDebugCounters.enabled) LottieDebugCounters.compositionsShown++
    onAnimationLoaded?.callOnUI()
  }

  // ---- Playback ----

  /**
   * play() replaces any pending start. resume() and an autoPlay start replace only a pending
   * autoPlay start: a pending play() or resume() stays unchanged, with its range and its seek.
   */
  private fun requestStart(start: Start) {
    val pending = pendingStart
    if ((start == Start.Resume || start == Start.AutoPlay) && pending != null && pending != Start.AutoPlay) return
    // A start without a range clears the stored range; an autoPlay start that lost to an explicit
    // start did not happen, so it keeps it (as on iOS).
    if (start == Start.AutoPlay) storedRange = null
    if (isReady()) {
      runStart(start)
      return
    }
    // Only an autoPlay start comes here with a run in flight (play() ends it first, resume() does
    // nothing). It replaces that run without onAnimationFinish, as a seek does. So end the run now:
    // pause(), reset() and resume() must not see it, and pauseAnimation() cancels lottie's restore
    // of a run suspended by window exit.
    if (runInFlight) {
      runInFlight = false
      animationView.pauseAnimation()
    }
    pendingStart = start
  }

  private fun isReady() = animationView.isAttachedToWindow && animationView.composition != null

  private fun runPendingStartIfReady() {
    val start = pendingStart ?: return
    if (!isReady()) return
    pendingStart = null
    runStart(start)
  }

  private fun runStart(start: Start) {
    // isReady() checked it.
    val composition = animationView.composition ?: return
    runInFlight = true
    when (start) {
      is Start.Range -> playRange(composition, start, fromCurrentFrame = false)
      Start.Whole -> playWhole()
      // The min and max frames of an earlier range can still be on the animator: a run without a
      // stored range plays the whole composition, as play() does.
      Start.Resume -> storedRange?.let { playRange(composition, it, fromCurrentFrame = true) } ?: playWhole()
      Start.AutoPlay -> {
        direction = Direction.FROM_SPEED
        applySpeed()
        seekWhole(if (progress >= 1.0) 0f else progress.toFloat())
        animationView.resumeAnimation()
      }
    }
  }

  /** The whole composition from the current frame, with the sign of the effective speed. */
  private fun playWhole() {
    animationView.setMinAndMaxProgress(0f, 1f)
    direction = Direction.FROM_SPEED
    applySpeed()
    animationView.resumeAnimation()
  }

  /**
   * A range run, with both frames clamped to the composition first. The range sets the direction
   * (setMinAndMaxFrame throws when min > max). playAnimation() starts at `startFrame`. With
   * [fromCurrentFrame] (resume()), the run continues from the current frame when that frame is
   * inside the range: from `startFrame` up to strictly before `endFrame` in the play direction.
   */
  private fun playRange(composition: LottieComposition, range: Start.Range, fromCurrentFrame: Boolean) {
    val first = composition.startFrame.toDouble()
    val last = composition.endFrame.toDouble()
    val start = range.startFrame.coerceIn(first, last)
    val end = range.endFrame.coerceIn(first, last)
    val reversed = start > end
    // Read first: a new min and max frame clamps the frame and drops its fraction.
    val progressBefore = animationView.progress
    val frame = composition.getFrameForProgress(progressBefore).toDouble()
    animationView.setMinAndMaxFrame(minOf(start, end).toInt(), maxOf(start, end).toInt())
    direction = if (reversed) Direction.BACKWARD else Direction.FORWARD
    // Both playAnimation() and resumeAnimation() read the direction from the speed sign.
    applySpeed()
    // The end side compares with `endFrame`, not lottie's max frame (`endFrame + 0.99`), so a frame
    // at or past `endFrame` (a finished run) plays the range again, as on iOS. The start side uses
    // lottie's bounds, where playAnimation() starts. 0.01 absorbs the float round trip through
    // progress.
    val inside =
      if (reversed) frame > end + END_EPSILON && frame <= animationView.maxFrame
      else frame >= animationView.minFrame && frame < end - END_EPSILON
    if (fromCurrentFrame && inside) {
      animationView.progress = progressBefore
      animationView.resumeAnimation()
    } else {
      animationView.playAnimation()
    }
  }

  /**
   * Ends the run in flight for play(), pause() and reset(). pauseAnimation() also cancels the
   * restore of a run suspended by window exit. Returns whether a run was in flight.
   */
  private fun interruptRun(): Boolean {
    if (!runInFlight) return false
    runInFlight = false
    animationView.pauseAnimation()
    return true
  }

  override fun play(startFrame: Double?, endFrame: Double?) {
    val start = if (startFrame != null && endFrame != null) Start.Range(startFrame, endFrame) else Start.Whole
    if (interruptRun()) emitFinish(true)
    storedRange = start as? Start.Range
    requestStart(start)
  }

  override fun reset() {
    pendingStart = null
    val wasInFlight = runInFlight
    runInFlight = false
    animationView.cancelAnimation()
    if (animationView.composition != null) seekWhole(0f)
    if (wasInFlight) emitFinish(true)
  }

  /**
   * A `progress` change with autoPlay off (spec "Seek"). It ends the run in flight without
   * onAnimationFinish: LottieValueAnimator.setFrame() alone does not stop the animator, and
   * pauseAnimation() also cancels the restore of a run suspended by window exit. Without a
   * composition, the next one loads at `progress` (onCompositionLoaded).
   */
  private fun seek() {
    pendingStart = null
    if (runInFlight) {
      runInFlight = false
      animationView.pauseAnimation()
    }
    if (animationView.composition != null) seekWhole(progress.toFloat())
  }

  override fun pause() {
    pendingStart = null
    if (interruptRun()) emitFinish(true) else animationView.pauseAnimation()
  }

  override fun resume() {
    // A run in flight already plays, or continues on window entry, so there is nothing to resume.
    // Calling resumeAnimation() on it would restart the animator's frame clock.
    if (runInFlight) return
    requestStart(Start.Resume)
  }

  // ---- Callbacks ----

  private fun emitFinish(isCancelled: Boolean) {
    onAnimationFinish?.callOnUI(isCancelled)
  }

  private fun emitFailure(message: String) {
    if (LottieDebugCounters.enabled) LottieDebugCounters.failures++
    onAnimationFailure?.callOnUI(message)
  }

  override fun dispose() {
    loadGeneration++
    cancelLoad()
    pendingStart = null
    runInFlight = false
    animationView.removeAnimatorListener(animatorListener)
    animationView.removeOnAttachStateChangeListener(attachListener)
    animationView.cancelAnimation()
    // Release the composition now: a disposed view can stay referenced until the next GC.
    (animationView.drawable as? LottieDrawable)?.clearComposition()
    onAnimationFinish = null
    onAnimationFailure = null
    onAnimationLoaded = null
    super.dispose()
  }

  companion object : HybridNativeLottieViewSpec.Companion {
    /** A frame closer than this to the end of a range counts as at the end (spec "Stored range"). */
    private const val END_EPSILON = 0.01

    /** Converts the renderer's 0xRRGGBBAA to Android ARGB. `null` for NaN or a value out of range. */
    private fun rgbaToArgb(color: Double): Int? =
      if (color.isFinite() && color >= 0 && color <= 0xffffffffL && color % 1 == 0.0) ViewState.colorToArgb(color) else null

    override fun constructor(): HybridNativeLottieView {
      val view = LottieAnimationView(AndroidHost.context)
      return HybridNativeLottieView(view, ViewState(view))
    }
  }
}

/** A file stream that opens the file at its first read. Closing an unread stream does nothing. */
private class FileOnFirstRead(private val file: File) : InputStream() {
  private var stream: FileInputStream? = null

  private fun opened(): FileInputStream = stream ?: FileInputStream(file).also { stream = it }

  override fun read(): Int = opened().read()

  override fun read(buffer: ByteArray, offset: Int, length: Int): Int = opened().read(buffer, offset, length)

  override fun available(): Int = stream?.available() ?: 0

  override fun close() {
    stream?.close()
  }
}

/**
 * Fonts for text layers drawn with a font: a text filter (`TextDelegate`) or an animation without
 * glyphs. lottie-android alone throws "Font asset not found" from `draw()` when
 * `assets/fonts/<family>.ttf` is missing, which crashes the app. v8 used React Native's font manager
 * here; this keeps its result without React Native: an app font from `assets/fonts/` (font name,
 * then family; `.ttf`, then `.otf`), else the system font with the style's weight (ADR 0016).
 */
private object AssetOrSystemFonts {
  private val typefaces = HashMap<String, Typeface>()

  fun delegate(assets: AssetManager): FontAssetDelegate =
    object : FontAssetDelegate() {
      override fun fetchFont(fontFamily: String): Typeface = typeface(assets, fontFamily, fontFamily, "")

      override fun fetchFont(fontFamily: String, fontStyle: String, fontName: String): Typeface =
        typeface(assets, fontName, fontFamily, fontStyle)
    }

  private fun typeface(assets: AssetManager, name: String, family: String, style: String): Typeface =
    typefaces.getOrPut("$name|$family|$style") { fromAssets(assets, name, family) ?: system(family, style) }

  private fun fromAssets(assets: AssetManager, name: String, family: String): Typeface? {
    for (base in listOf(name, family)) {
      for (extension in listOf(".ttf", ".otf")) {
        try {
          return Typeface.createFromAsset(assets, "fonts/$base$extension")
        } catch (_: RuntimeException) {
          // Not in the app's assets; try the next file, then the system font.
        }
      }
    }
    return null
  }

  /** The system font for the family, with the weight of the style name as v8 mapped it. */
  private fun system(family: String, style: String): Typeface {
    val italic = style.contains("Italic")
    val weight =
      when {
        style.contains("Thin") -> 100
        style.contains("Light") -> 300
        style.contains("Medium") -> 500
        style.contains("SemiBold") || style.contains("Semibold") -> 600
        style.contains("Bold") -> 700
        style.contains("Black") || style.contains("Heavy") -> 900
        else -> 400
      }
    val base = Typeface.create(family, Typeface.NORMAL)
    if (Build.VERSION.SDK_INT >= 28) return Typeface.create(base, weight, italic)
    val bold = weight >= 600
    val flags =
      when {
        bold && italic -> Typeface.BOLD_ITALIC
        bold -> Typeface.BOLD
        italic -> Typeface.ITALIC
        else -> Typeface.NORMAL
      }
    return Typeface.create(base, flags)
  }
}
