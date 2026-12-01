internal import Lottie
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// The renderer frames this view. It hosts the `LottieAnimationView` and reports window attachment,
/// because `LottieAnimationViewBase.didMoveToWindow` is not `open` and cannot be overridden.
final class LottieContainerView: UIView {
  let animationView = LottieAnimationView(frame: .zero)
  var onMoveToWindow: (() -> Void)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    animationView.contentMode = .scaleAspectFit
    animationView.backgroundBehavior = .pauseAndRestore
    addSubview(animationView)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    animationView.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      onMoveToWindow?()
    }
  }
}

/// Phase 1: sources (json, name), resizeMode, loop, speed, autoPlay, progress and the imperative
/// methods work. Every other prop is stored only. Setters store; `afterUpdate()` applies.
/// JavaScript runs on the main thread, so nothing here dispatches to another queue.
final class HybridNativeLottieView: HybridNativeLottieViewSpec {
  typealias AllowedChildrenType = Never

  let view = LottieContainerView(frame: .zero)
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  private var animationView: LottieAnimationView { view.animationView }

  override init() throws {
    try super.init()
    animationView.animationLoaded = { [weak self] _, _ in
      guard let self else { return }
      self.applyCompositionDependent()
      self.emit(self.onAnimationLoaded, ())
    }
    view.onMoveToWindow = { [weak self] in
      self?.startAutoPlayIfNeeded()
    }
  }

  // MARK: Props (stored; applied in afterUpdate)

  var sourceName: String?
  var sourceJson: String?
  var sourceURL: String?
  var sourceDotLottieURI: String?
  var resizeMode: LottieResizeMode = .contain
  var renderMode: LottieRenderMode = .automatic
  var imageAssetsFolder: String?
  var progress: Double = 0
  var speed: Double = 1
  var duration: Double?
  var loop = true
  var autoPlay = false
  var enableMergePathsAndroidForKitKatAndAbove = false
  var applyOpacityToLayersAndroid = false
  var enableSafeModeAndroid = false
  var hardwareAccelerationAndroid = false
  var cacheComposition = true
  var colorFilters: [LottieColorFilter] = []
  var textFiltersAndroid: [LottieTextFilterAndroid] = []
  var textFiltersIOS: [LottieTextFilterIOS] = []
  var onAnimationFinish: (any Callback<(Bool), Void>)?
  var onAnimationFailure: (any Callback<(String), Void>)?
  var onAnimationLoaded: (any Callback<(), Void>)?

  // MARK: Applied state

  private enum Source: Equatable {
    case json(String), name(String), dotLottie(String), url(String)
  }

  private var appliedSource: Source?
  private var appliedProgress: Double = 0

  func afterUpdate() {
    switch resizeMode {
    case .cover: animationView.contentMode = .scaleAspectFill
    case .contain: animationView.contentMode = .scaleAspectFit
    case .center: animationView.contentMode = .center
    }

    let source = pendingSource()
    if source != appliedSource {
      appliedSource = source
      load(source)
    } else {
      applyCompositionDependent()
    }
  }

  private func pendingSource() -> Source? {
    if let json = sourceJson { return .json(json) }
    if let name = sourceName { return .name(name) }
    if let uri = sourceDotLottieURI { return .dotLottie(uri) }
    if let url = sourceURL { return .url(url) }
    return nil
  }

  private func load(_ source: Source?) {
    switch source {
    case .none:
      animationView.animation = nil
    case .json(let json):
      guard let data = json.data(using: .utf8),
            let animation = try? LottieAnimation.from(data: data) else {
        emit(onAnimationFailure, "Unable to create the lottie animation object from the JSON source")
        return
      }
      // Fires `animationLoaded`, which applies the composition-dependent props.
      animationView.animation = animation
    case .name(let name):
      let cache = cacheComposition ? LottieAnimationCache.shared : nil
      guard let animation = LottieAnimation.named(name, bundle: .main, animationCache: cache) else {
        emit(onAnimationFailure, "Unable to find the lottie animation named \"\(name)\" in the main bundle")
        return
      }
      animationView.animation = animation
    case .dotLottie, .url:
      // Phase 2: remote and dotLottie loading.
      emit(onAnimationFailure, "URL and dotLottie sources are not implemented yet")
    }
  }

  private func applyCompositionDependent() {
    guard animationView.animation != nil else { return }
    animationView.loopMode = loop ? .loop : .playOnce
    animationView.animationSpeed = CGFloat(speed)
    let progressChanged = progress != appliedProgress
    appliedProgress = progress
    if autoPlay {
      if !animationView.isAnimationPlaying || progressChanged {
        startPlayback(fromProgress: progress)
      }
    } else if progressChanged {
      animationView.currentProgress = AnimationProgressTime(progress)
    }
  }

  private func startAutoPlayIfNeeded() {
    guard autoPlay, animationView.animation != nil, !animationView.isAnimationPlaying else { return }
    startPlayback(fromProgress: progress)
  }

  private func startPlayback(fromProgress progress: Double) {
    let from = progress >= 1 ? 0 : progress
    animationView.play(
      fromProgress: AnimationProgressTime(from),
      toProgress: 1,
      loopMode: loop ? .loop : .playOnce,
      completion: makeFinishCompletion()
    )
  }

  private func makeFinishCompletion() -> LottieCompletionBlock {
    return { [weak self] finished in
      guard let self else { return }
      self.emit(self.onAnimationFinish, !finished)
    }
  }

  private func emit<Arguments>(_ callback: (any Callback<Arguments, Void>)?, _ arguments: Arguments) {
    guard let callback else { return }
    do {
      try callback.callSync(arguments)
    } catch {
      print("nitro-ui-lottie: callback threw: \(error)")
    }
  }

  // MARK: Methods

  func play(startFrame: Double?, endFrame: Double?) throws {
    if let startFrame, let endFrame {
      animationView.play(
        fromFrame: AnimationFrameTime(startFrame),
        toFrame: AnimationFrameTime(endFrame),
        loopMode: loop ? .loop : .playOnce,
        completion: makeFinishCompletion()
      )
    } else {
      animationView.play(completion: makeFinishCompletion())
    }
  }

  func reset() throws {
    animationView.currentProgress = 0
    animationView.pause()
    appliedProgress = 0
  }

  func pause() throws {
    animationView.pause()
  }

  func resume() throws {
    animationView.play(completion: makeFinishCompletion())
  }
}
