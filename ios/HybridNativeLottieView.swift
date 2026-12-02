internal import Lottie
internal import NitroModules
internal import NitroUIRenderer
internal import UIKit

/// Reports window moves after Lottie has handled them. Added after the `LottieAnimationView`, so
/// its `didMoveToWindow` runs after Lottie's own (`LottieAnimationViewBase.didMoveToWindow` is not
/// `open`). This depends on UIKit calling `didMoveToWindow` on sibling views in subview order, as
/// it does on the iOS 27.2 simulator. Debug builds check that order (ADR 0017).
private final class WindowObserverView: UIView {
  var onMoveToWindow: ((_ inWindow: Bool) -> Void)?

  override func didMoveToWindow() {
    super.didMoveToWindow()
    onMoveToWindow?(window != nil)
  }
}

#if DEBUG
/// Records window moves. The container puts it first, before the `LottieAnimationView`.
private final class MoveRecorderView: UIView {
  var moved = false

  override func didMoveToWindow() {
    super.didMoveToWindow()
    moved = true
  }
}
#endif

/// The renderer frames this view. It hosts the `LottieAnimationView` and reports when the view
/// becomes attached or detached, after Lottie has handled a window move.
///
/// Attached: in a window, and no `UICollectionViewCell` ancestor is hidden. `UICollectionView`
/// keeps the cells of its reuse pool as hidden subviews, so a cell scrolled out of a list stays in
/// the window (ADR 0017). All cell ancestors count: a row of a horizontal list in a pooled cell of
/// a vertical list has a shown cell of its own. On each window entry the container observes the
/// `hidden` of these cells' layers with KVO, so nothing runs per frame.
final class LottieContainerView: UIView {
  let animationView = LottieAnimationView(frame: .zero)
  private let windowObserver = WindowObserverView(frame: .zero)
  #if DEBUG
  private let moveRecorder = MoveRecorderView(frame: .zero)
  #endif
  private var cellObservations: [NSKeyValueObservation] = []
  private(set) var isAttached = false

  var onAttachedChange: ((_ attached: Bool) -> Void)?

  override init(frame: CGRect) {
    super.init(frame: frame)
    animationView.contentMode = .scaleAspectFit
    // Lottie restores a suspended run when the app returns to the foreground. Window exit and
    // entry are handled by `HybridNativeLottieView` (ADR 0017).
    animationView.backgroundBehavior = .pauseAndRestore
    #if DEBUG
    moveRecorder.isHidden = true
    addSubview(moveRecorder)
    #endif
    addSubview(animationView)
    windowObserver.isHidden = true
    addSubview(windowObserver)
    windowObserver.onMoveToWindow = { [unowned self] inWindow in
      #if DEBUG
      checkMoveOrder()
      #endif
      observeCells(inWindow ? ancestorCells() : [])
      updateAttached()
    }
  }

  private func ancestorCells() -> [UICollectionViewCell] {
    var cells: [UICollectionViewCell] = []
    var current = superview
    while let view = current {
      if let cell = view as? UICollectionViewCell { cells.append(cell) }
      current = view.superview
    }
    return cells
  }

  /// New observations replace, and so remove, the previous ones. `UICollectionView` hides a pooled
  /// cell through its layer, not `UIView.isHidden`'s setter, so only the layer's `hidden` sends a
  /// change (checked on iOS 27.2.1).
  private func observeCells(_ cells: [UICollectionViewCell]) {
    cellObservations = cells.map { cell in
      cell.layer.observe(\.isHidden) { [weak self] _, _ in
        self?.updateAttached()
      }
    }
  }

  private func updateAttached() {
    let attached = window != nil && !ancestorCells().contains { $0.isHidden }
    guard attached != isAttached else { return }
    isAttached = attached
    onAttachedChange?(attached)
  }

  #if DEBUG
  /// Lottie's window handler must run before ours. It does when the `LottieAnimationView` comes
  /// before the observer in `subviews` and UIKit calls siblings in that order: then the recorder,
  /// which comes first, has already seen this move.
  private func checkMoveOrder() {
    let lottieIndex = subviews.firstIndex(of: animationView) ?? .max
    let observerIndex = subviews.firstIndex(of: windowObserver) ?? .min
    if !moveRecorder.moved || lottieIndex > observerIndex {
      assertionFailure("LottieContainerView: the window observer ran before Lottie's own didMoveToWindow (ADR 0017)")
    }
    moveRecorder.moved = false
  }
  #endif

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    animationView.frame = bounds
  }
}

/// The NitroUI Lottie view for iOS. The spec's doc comment is the contract; ADRs 0014, 0015 and
/// 0017 record the decisions. JavaScript runs on the main thread: setters store, `afterUpdate()`
/// applies, and only network and file loads leave the main thread.
final class HybridNativeLottieView: HybridNativeLottieViewSpec {
  typealias AllowedChildrenType = Never

  let view = LottieContainerView(frame: .zero)
  let layoutNode = LayoutNode()
  var parentReference: (any HybridViewSpec)?
  var gestureRecognizers: [any HybridGestureRecognizerSpec] = []

  private var animationView: LottieAnimationView { view.animationView }

  override init() throws {
    try super.init()
    view.onAttachedChange = { [weak self] attached in
      if attached {
        self?.didAttach()
      } else {
        self?.didDetach()
      }
    }
    LottieDebugCounters.register(self)
  }

  deinit {
    loadTask?.cancel()
  }

  func dispose() {
    loadGeneration &+= 1
    loadTask?.cancel()
    loadTask = nil
    pendingStart = nil
    run = nil
    animationView.animation = nil
    view.onAttachedChange = nil
    onAnimationFinish = nil
    onAnimationFailure = nil
    onAnimationLoaded = nil
  }

  // MARK: Props (stored; applied in afterUpdate)

  var sourceName: String?
  var sourceJson: String?
  var sourceURL: String?
  var sourceDotLottieURI: String?
  // A change reloads like a source change (spec "Sources and list reuse").
  var recyclingKey: String?
  var resizeMode: LottieResizeMode = .contain
  var renderMode: LottieRenderMode = .automatic
  var imageAssetsFolder: String?
  var progress: Double = 0
  var speed: Double = 1
  var duration: Double?
  var loop = true
  var autoPlay = false
  // Android only.
  var enableMergePathsAndroidForKitKatAndAbove = false
  var applyOpacityToLayersAndroid = false
  var enableSafeModeAndroid = false
  var hardwareAccelerationAndroid = false
  var textFiltersAndroid: [LottieTextFilterAndroid] = []

  var cacheComposition = true
  // The wrapper sets these only when their contents change. A flag, not a comparison, because a
  // `NaN` color never equals itself.
  var colorFilters: [LottieColorFilter] = [] {
    didSet { colorFiltersChanged = true }
  }
  var textFiltersIOS: [LottieTextFilterIOS] = [] {
    didSet { textFiltersChanged = true }
  }
  var onAnimationFinish: (any Callback<(Bool), Void>)?
  var onAnimationFailure: (any Callback<(String), Void>)?
  var onAnimationLoaded: (any Callback<(), Void>)?

  // MARK: Applied state

  private enum Source: Equatable {
    case json(String), name(String), dotLottie(String), url(String)
  }

  /// How a run plays. `whole` plays the whole composition, from `progress` when set, else from the
  /// current frame. `range` plays the frames as given, clamped to the composition; `restart` seeks
  /// to `from` first, otherwise it continues from the current frame when that frame is inside the
  /// range (spec "Stored range").
  private enum Start {
    case whole(fromProgress: Double?)
    case range(from: Double, to: Double, restart: Bool)
  }

  /// The run in flight. A run suspended by window exit is still in flight.
  private struct Run {
    let id: UInt64
    let start: Start
    /// Paused by window exit; it continues on window entry.
    var suspended = false

    var isRange: Bool {
      if case .range = start { return true }
      return false
    }
  }

  private var appliedSource: Source?
  private var appliedRecyclingKey: String?
  private var loadGeneration: UInt64 = 0
  private var loadTask: URLSessionDataTask?

  private var run: Run?
  private var runCounter: UInt64 = 0
  private var pendingStart: Start?
  /// Whether `pendingStart` came from `play()` or `resume()` rather than `autoPlay`.
  private var pendingStartIsExplicit = false
  /// The range of the last `play(start, end)`, which `resume()` keeps.
  private var lastRange: (from: Double, to: Double)?

  private var previousProgress: Double = 0
  private var previousAutoPlay = false

  private var colorFiltersChanged = false
  private var textFiltersChanged = false
  /// The resolved `colorFilters`. Lottie keeps value providers only while a composition is loaded
  /// (`setValueProvider` does nothing without one), so they are installed after each load.
  private var colorProviders: [(keypath: AnimationKeypath, provider: ColorValueProvider)] = []
  private var colorProvidersInstalled = false
  private var appliedImageAssetsFolder: String?
  /// A dotLottie load can replace the image provider with the archive's own.
  private var imageProviderReplaced = false

  func afterUpdate() {
    // Lottie's setter lays the view out again, so set it only when it changes.
    let contentMode: UIView.ContentMode
    switch resizeMode {
    case .cover: contentMode = .scaleAspectFill
    case .contain: contentMode = .scaleAspectFit
    case .center: contentMode = .center
    }
    if animationView.contentMode != contentMode {
      animationView.contentMode = contentMode
    }

    let source = pendingSource()
    // A new item in a reused view can have the same source; its key marks it as new.
    let sourceChanged = source != appliedSource || recyclingKey != appliedRecyclingKey
    appliedRecyclingKey = recyclingKey
    if sourceChanged {
      clearComposition()
    }

    // Resolved before a render mode change, which installs them on the new layer.
    let colorFiltersNeedInstall = colorFiltersChanged
    if colorFiltersChanged {
      colorFiltersChanged = false
      resolveColorFilters()
    }
    let layerRebuilt = applyRenderMode()
    if case .dotLottie = source {} else {
      applyImageProvider()
    }
    applyTextFilters()
    if colorFiltersNeedInstall && !layerRebuilt {
      installColorFilters()
    }

    let progressChanged = progress != previousProgress
    let autoPlayTurnedOn = autoPlay && !previousAutoPlay
    previousProgress = progress
    previousAutoPlay = autoPlay

    if sourceChanged {
      appliedSource = source
      if let source {
        load(source)
      }
    } else {
      applyLoopAndSpeed()
      if autoPlay && (progressChanged || autoPlayTurnedOn) {
        // Without a composition there is nothing to start; a composition that loads later
        // requests its own start.
        if animationView.animation != nil {
          requestAutoPlay()
        }
      } else if progressChanged {
        seek()
      }
    }
  }

  /// Ends a run in flight (also one suspended by window exit) and drops a pending start, without
  /// a finish, because it is a prop change. Then parks at `progress`; a composition that is not
  /// loaded yet loads there.
  private func seek() {
    run = nil
    pendingStart = nil
    if animationView.animation != nil {
      animationView.currentProgress = AnimationProgressTime(progress)
    }
  }

  // MARK: Sources

  private func pendingSource() -> Source? {
    if let json = sourceJson { return .json(json) }
    if let name = sourceName { return .name(name) }
    if let uri = sourceDotLottieURI { return .dotLottie(uri) }
    if let url = sourceURL { return .url(url) }
    return nil
  }

  /// Steps 1 to 3 of a source change: forget the old load and run, then remove the old
  /// composition so its frame is never drawn again.
  private func clearComposition() {
    loadGeneration &+= 1
    if loadTask != nil { LottieDebugCounters.count(&LottieDebugCounters.loadsAbandoned) }
    loadTask?.cancel()
    loadTask = nil
    pendingStart = nil
    run = nil
    lastRange = nil
    // Lottie keeps the providers across `animation = nil` and gives them to the next composition,
    // and can remove them only while a composition is loaded.
    removeColorFilters()
    animationView.animation = nil
  }

  private func load(_ source: Source) {
    let cache = cacheComposition ? LottieAnimationCache.shared : nil
    switch source {
    case .json(let json):
      if let animation = cache?.animation(forKey: json) {
        LottieDebugCounters.count(&LottieDebugCounters.cacheHits)
        show(animation)
        return
      }
      do {
        let animation = try LottieDebugCounters.timeMainThreadLoad { try LottieAnimation.from(data: Data(json.utf8)) }
        cache?.setAnimation(animation, forKey: json)
        show(animation)
      } catch {
        fail("Unable to parse the Lottie JSON source: \(error)")
      }
    case .name(let name):
      // The key `LottieAnimation.named` uses for the main bundle with no subdirectory.
      if let animation = cache?.animation(forKey: Bundle.main.bundlePath + "/" + name) {
        LottieDebugCounters.count(&LottieDebugCounters.cacheHits)
        show(animation)
        return
      }
      let named = LottieDebugCounters.timeMainThreadLoad { LottieAnimation.named(name, bundle: .main, animationCache: cache) }
      guard let animation = named else {
        fail("Unable to find the Lottie animation named \"\(name)\" in the main bundle")
        return
      }
      show(animation)
    case .url(let raw):
      fetch(raw, isDotLottie: false)
    case .dotLottie(let raw):
      fetch(raw, isDotLottie: true)
    }
  }

  private enum Fetched {
    case animation(LottieAnimation)
    case dotLottie(DotLottieFile)
    case failure(String)
  }

  /// Downloads and decodes off the main thread, then applies the result on the main thread only
  /// while its load generation is current. `URLSession` also reads `file://` URLs. With
  /// `cacheComposition`, the resolved URL is the cache key and a hit is applied synchronously.
  private func fetch(_ raw: String, isDotLottie: Bool) {
    let url = Self.resolveURL(raw)
    let cacheKey = cacheComposition ? url.absoluteString : nil
    if let cacheKey {
      if isDotLottie, let file = DotLottieCache.sharedCache.file(forKey: cacheKey) {
        LottieDebugCounters.count(&LottieDebugCounters.cacheHits)
        show(file)
        return
      }
      if !isDotLottie, let animation = LottieAnimationCache.shared?.animation(forKey: cacheKey) {
        LottieDebugCounters.count(&LottieDebugCounters.cacheHits)
        show(animation)
        return
      }
    }
    LottieDebugCounters.count(&LottieDebugCounters.backgroundLoads)
    let generation = loadGeneration
    let task = URLSession.shared.dataTask(with: url) { [weak self] data, response, error in
      let result = Self.decode(url: url, data: data, response: response, error: error, isDotLottie: isDotLottie)
      DispatchQueue.main.async {
        self?.fetched(result, cacheKey: cacheKey, generation: generation)
      }
    }
    loadTask = task
    task.resume()
  }

  /// A scheme-less path is relative to the main bundle's resources.
  private static func resolveURL(_ raw: String) -> URL {
    if let url = URL(string: raw), url.scheme != nil { return url }
    return URL(fileURLWithPath: raw, relativeTo: Bundle.main.resourceURL)
  }

  private static func decode(url: URL, data: Data?, response: URLResponse?, error: Error?, isDotLottie: Bool) -> Fetched {
    let kind = isDotLottie ? "dotLottie file" : "Lottie animation"
    if let error {
      return .failure("Unable to load the \(kind) from \(url.absoluteString): \(error.localizedDescription)")
    }
    if let http = response as? HTTPURLResponse, !(200..<300).contains(http.statusCode) {
      return .failure("Unable to load the \(kind) from \(url.absoluteString): HTTP \(http.statusCode)")
    }
    guard let data, !data.isEmpty else {
      return .failure("Unable to load the \(kind) from \(url.absoluteString): no data")
    }
    if isDotLottie {
      // Lottie unzips into `temporaryDirectory/<filename>` and removes that folder after a good
      // load. A name from the URL can be empty (the whole temporary directory) or shared by two
      // loads, so each load gets its own name. A failed load leaves its files, so remove them.
      let filename = UUID().uuidString
      switch DotLottieFile.SynchronouslyBlockingCurrentThread.loadedFrom(data: data, filename: filename) {
      case .success(let file):
        return .dotLottie(file)
      case .failure(let error):
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent(filename)
        try? FileManager.default.removeItem(at: folder)
        try? FileManager.default.removeItem(at: folder.appendingPathExtension("lottie"))
        return .failure("Unable to read the dotLottie file from \(url.absoluteString): \(error)")
      }
    }
    do {
      return .animation(try LottieAnimation.from(data: data))
    } catch {
      return .failure("Unable to parse the Lottie animation from \(url.absoluteString): \(error)")
    }
  }

  private func fetched(_ result: Fetched, cacheKey: String?, generation: UInt64) {
    guard generation == loadGeneration else {
      LottieDebugCounters.count(&LottieDebugCounters.staleResultsDropped)
      return
    }
    loadTask = nil
    switch result {
    case .animation(let animation):
      if let cacheKey { LottieAnimationCache.shared?.setAnimation(animation, forKey: cacheKey) }
      show(animation)
    case .dotLottie(let file):
      if let cacheKey { DotLottieCache.sharedCache.setFile(file, forKey: cacheKey) }
      show(file)
    case .failure(let message):
      fail(message)
    }
  }

  private func show(_ animation: LottieAnimation) {
    animationView.animation = animation
    compositionLoaded()
  }

  private func show(_ file: DotLottieFile) {
    // Sets the archive's loop mode, speed and image provider, then the animation. Our props
    // override the first two in `compositionLoaded()`.
    animationView.loadAnimation(from: file)
    imageProviderReplaced = true
    guard animationView.animation != nil else {
      fail("The dotLottie file has no animation")
      return
    }
    compositionLoaded()
  }

  private func compositionLoaded() {
    installColorFilters()
    applyLoopAndSpeed()
    animationView.currentProgress = AnimationProgressTime(progress)
    if autoPlay {
      requestAutoPlay()
    } else {
      runPendingStartIfReady()
    }
    LottieDebugCounters.count(&LottieDebugCounters.compositionsShown)
    emit(onAnimationLoaded, ())
  }

  // MARK: Props that need no composition

  /// Returns whether it rebuilt the layer of a loaded composition, which installs the color filters.
  private func applyRenderMode() -> Bool {
    let engine: RenderingEngineOption
    switch renderMode {
    case .automatic: engine = .automatic
    case .hardware: engine = .coreAnimation
    case .software: engine = .mainThread
    }
    guard animationView.configuration.renderingEngine != engine else { return false }
    // The setter rebuilds the layer in place: it drops the run's context and shows the first frame.
    // Restore the frame and continue the run without a finish.
    let frame = animationView.realtimeAnimationFrame
    var configuration = animationView.configuration
    configuration.renderingEngine = engine
    animationView.configuration = configuration
    guard animationView.animation != nil else { return false }
    // Without a context these setters add no animation. Set them before the run continues: after it,
    // before the new layer's first display, they read frame 0 and restart the run there.
    applyLoopAndSpeed()
    // The new layer gets Lottie's providers in no fixed order; install them again in prop order.
    installColorFilters()
    animationView.currentFrame = frame
    // A suspended run continues on window entry.
    if let run, !run.suspended {
      play(run.start, runID: run.id, continuing: true)
    }
    return true
  }

  private func applyImageProvider() {
    guard imageProviderReplaced || imageAssetsFolder != appliedImageAssetsFolder else { return }
    animationView.imageProvider = BundleImageProvider(bundle: .main, searchPath: imageAssetsFolder)
    appliedImageAssetsFolder = imageAssetsFolder
    imageProviderReplaced = false
  }

  private func applyTextFilters() {
    guard textFiltersChanged else { return }
    textFiltersChanged = false
    let texts = Dictionary(textFiltersIOS.map { ($0.keypath, $0.text) }, uniquingKeysWith: { _, last in last })
    animationView.textProvider = texts.isEmpty ? DefaultTextProvider() : DictionaryTextProvider(texts)
  }

  /// Resolves the prop once per change, so an invalid entry is reported once.
  private func resolveColorFilters() {
    colorProviders = colorFilters.compactMap { filter in
      // Lottie matches stored keypaths as regular expressions, where `.` does not match a line
      // break, so `**.Color` would not remove such a provider and it would stay on a reused view.
      // `.newlines` is the set of line terminators that ICU's `.` skips.
      if filter.keypath.rangeOfCharacter(from: .newlines) != nil {
        fail("Invalid colorFilters keypath \(filter.keypath.debugDescription): line breaks are not supported")
        return nil
      }
      guard let rgba = UInt32(exactly: filter.color) else {
        fail("Invalid colorFilters color \(filter.color) for keypath \"\(filter.keypath)\": expected 0xRRGGBBAA")
        return nil
      }
      let color = LottieColor(
        r: Double((rgba >> 24) & 0xFF) / 255,
        g: Double((rgba >> 16) & 0xFF) / 255,
        b: Double((rgba >> 8) & 0xFF) / 255,
        a: Double(rgba & 0xFF) / 255
      )
      return (Self.colorKeypath(filter.keypath), ColorValueProvider(color))
    }
  }

  /// Replaces the installed providers with `colorProviders`. Needs a loaded composition.
  private func installColorFilters() {
    guard animationView.animation != nil else { return }
    removeColorFilters()
    for (keypath, provider) in colorProviders {
      animationView.setValueProvider(provider, keypath: keypath)
    }
    colorProvidersInstalled = !colorProviders.isEmpty
  }

  /// Removes every installed provider from the layer and from Lottie's list. All of them end in
  /// `Color`, so one `**.Color` removes them all. Lottie matches the stored keypaths as regular
  /// expressions, so removing each by its own keypath fails for names such as `Shape (1)`.
  private func removeColorFilters() {
    guard colorProvidersInstalled, animationView.animation != nil else { return }
    animationView.removeValueProvider(for: AnimationKeypath(keypath: "**.Color"))
    colorProvidersInstalled = false
  }

  /// The `Color` properties under a filter keypath. The main-thread engine matches no keypath with
  /// two `**` in a row, so `**` and a keypath that ends in `.**` get no second one.
  private static func colorKeypath(_ keypath: String) -> AnimationKeypath {
    if keypath.isEmpty { return AnimationKeypath(keypath: "**.Color") }
    if keypath == "**" || keypath.hasSuffix(".**") { return AnimationKeypath(keypath: "\(keypath).Color") }
    return AnimationKeypath(keypath: "\(keypath).**.Color")
  }

  // MARK: Playback

  /// `loopMode` and `animationSpeed` add Lottie's in-flight animation again when set, so they are
  /// set only when the value changes. A run suspended by window exit has no Lottie context, so
  /// they apply off-window without playing it.
  private func applyLoopAndSpeed() {
    guard let animation = animationView.animation else { return }
    let loopMode: LottieLoopMode = loop ? .loop : .playOnce
    if animationView.loopMode != loopMode {
      animationView.loopMode = loopMode
    }
    let effectiveSpeed = duration.map { animation.duration * 1000 / $0 } ?? speed
    // A range run takes its direction from the range, so it plays at |effectiveSpeed|.
    let appliedSpeed = CGFloat(run?.isRange == true ? abs(effectiveSpeed) : effectiveSpeed)
    if animationView.animationSpeed != appliedSpeed {
      animationView.animationSpeed = appliedSpeed
    }
  }

  /// An `autoPlay` start never replaces a pending explicit start: the app's own `play()` or
  /// `resume()` wins, and runs as soon as it can.
  private func requestAutoPlay() {
    if pendingStart != nil && pendingStartIsExplicit {
      runPendingStartIfReady()
      return
    }
    lastRange = nil
    run = nil
    requestStart(.whole(fromProgress: progress >= 1 ? 0 : progress), explicit: false)
  }

  /// The one start path. Starts now when the view is attached and a composition is loaded,
  /// otherwise keeps the start in the single `pendingStart` slot.
  private func requestStart(_ start: Start, explicit: Bool) {
    pendingStart = nil
    if view.isAttached, animationView.animation != nil {
      begin(start)
    } else {
      pendingStart = start
      pendingStartIsExplicit = explicit
    }
  }

  private func runPendingStartIfReady() {
    guard let start = pendingStart, view.isAttached, animationView.animation != nil else { return }
    pendingStart = nil
    begin(start)
  }

  /// Lottie's own window-entry restore (`backgroundBehavior = .pauseAndRestore`) adds the animation
  /// again, and a start or a `loopMode`/`animationSpeed` setter before the next display reads the
  /// frame of that animation as 0 or the end frame and restarts there. The app's return to the
  /// foreground also restores a saved context while the view has no window, so the run plays
  /// off-screen. So window exit pauses the run, which drops Lottie's saved context, and window
  /// entry continues it once, after Lottie's handler. A hidden list cell (detach in a window) is
  /// handled the same way.
  private func didDetach() {
    guard run?.suspended == false else { return }
    animationView.pause()
    run?.suspended = true
  }

  /// Runs after Lottie's handler, which has no context to restore.
  private func didAttach() {
    if let run, run.suspended {
      self.run?.suspended = false
      play(run.start, runID: run.id, continuing: true)
    }
    runPendingStartIfReady()
  }

  private func begin(_ start: Start) {
    runCounter &+= 1
    run = Run(id: runCounter, start: start)
    applyLoopAndSpeed()
    play(start, runID: runCounter)
  }

  /// Plays `start` for the run `runID`. A continuation (window entry, a render mode change) plays on
  /// from the current frame and never seeks, also at the run's end: the run then ends.
  private func play(_ start: Start, runID: UInt64, continuing: Bool = false) {
    guard let animation = animationView.animation else { return }
    // Lottie calls the completion of a replaced or removed animation with `false`. Every
    // interruption is reported by this class, so only a natural end of the current run counts.
    let completion: LottieCompletionBlock = { [weak self] finished in
      guard finished, let self, self.run?.id == runID else { return }
      self.run = nil
      self.emit(self.onAnimationFinish, false)
    }
    switch start {
    case .whole(let fromProgress):
      if let fromProgress, !continuing {
        animationView.currentProgress = AnimationProgressTime(fromProgress)
      }
      let frame = Double(animationView.currentFrame)
      let end = Double(animation.endFrame)
      // A run that plays backwards starts where Lottie decides.
      if animationView.animationSpeed >= 0, continuing || end - frame > Self.endEpsilon, playsOnceNearEnd(frame: frame, end: end) {
        animationView.play(fromFrame: AnimationFrameTime(frame), toFrame: AnimationFrameTime(end), completion: completion)
      } else {
        // From the current frame, or from the first frame when it is at the end.
        animationView.play(completion: completion)
      }
    case .range(let rawFrom, let rawTo, let restart):
      let first = Double(animation.startFrame)
      let last = Double(animation.endFrame)
      let from = min(max(rawFrom, first), last)
      let to = min(max(rawTo, first), last)
      let frame = Double(animationView.currentFrame)
      // Inside: from `from` up to strictly before `to`, in the play direction. A frame at or past
      // `to` (a finished run) plays the range again.
      let inside = from <= to
        ? from <= frame && frame < to - Self.endEpsilon
        : to + Self.endEpsilon < frame && frame <= from
      if continuing || (!restart && inside) {
        if playsOnceNearEnd(frame: frame, end: to) {
          animationView.play(fromFrame: AnimationFrameTime(frame), toFrame: AnimationFrameTime(to), completion: completion)
          return
        }
      } else {
        animationView.currentFrame = AnimationFrameTime(from)
      }
      animationView.play(fromFrame: AnimationFrameTime(from), toFrame: AnimationFrameTime(to), completion: completion)
    }
  }

  /// A frame closer than this to the end of a run counts as at the end (spec "Stored range").
  private static let endEpsilon = 0.01

  /// The Core Animation engine starts at the current frame only when `round(currentFrame)` is inside
  /// the played range, without its end frame. Within half a frame of the end it starts at the first
  /// frame, so a run that plays once would play again. Such a run is played from the current frame
  /// to its end on its own. A looping run there starts its next loop less than half a frame early.
  private func playsOnceNearEnd(frame: Double, end: Double) -> Bool {
    animationView.loopMode == .playOnce && abs(end - frame) < 0.5
  }

  /// Ends the run in flight with `onAnimationFinish(true)`. The state is cleared first, because the
  /// handler can call back into this view.
  private func interruptRun() {
    guard run != nil else { return }
    run = nil
    emit(onAnimationFinish, true)
  }

  private func fail(_ message: String) {
    LottieDebugCounters.count(&LottieDebugCounters.failures)
    emit(onAnimationFailure, message)
  }

  private func emit<Arguments>(_ callback: (any Callback<Arguments, Void>)?, _ arguments: Arguments) {
    guard let callback else { return }
    do {
      try callback.callSync(arguments)
    } catch {
      UIErrorHandler.report(error)
    }
  }

  // MARK: Methods

  func play(startFrame: Double?, endFrame: Double?) throws {
    interruptRun()
    if let startFrame, let endFrame {
      lastRange = (startFrame, endFrame)
      requestStart(.range(from: startFrame, to: endFrame, restart: true), explicit: true)
    } else {
      lastRange = nil
      requestStart(.whole(fromProgress: nil), explicit: true)
    }
  }

  // Stop first, then emit: a `play()` from the finish handler must not be undone afterwards.
  func reset() throws {
    pendingStart = nil
    animationView.pause()
    animationView.currentProgress = 0
    interruptRun()
  }

  func pause() throws {
    pendingStart = nil
    animationView.pause()
    interruptRun()
  }

  func resume() throws {
    // A run in flight already continues (or will, on window entry), so there is nothing to resume.
    guard run == nil else { return }
    // A pending `play()` or `resume()` stays as it is: a pending `play(start, end)` keeps its seek
    // to `start`. `resume()` replaces only a pending `autoPlay` start.
    if pendingStart != nil && pendingStartIsExplicit { return }
    // A stored range continues from the current frame when it is inside the range, else it starts
    // at the range's start frame (see `play(_:runID:)`).
    if let lastRange {
      requestStart(.range(from: lastRange.from, to: lastRange.to, restart: false), explicit: true)
    } else {
      requestStart(.whole(fromProgress: nil), explicit: true)
    }
  }
}
