internal import Lottie
internal import NitroModules
internal import UIKit

/// Debug-only counters (ADR 0018). Only the main thread reads or changes them. In a release build
/// `enabled` is `false` and every method returns at once.
enum LottieDebugCounters {
  #if DEBUG
  static let enabled = true
  #else
  static let enabled = false
  #endif

  private final class WeakView {
    weak var value: HybridNativeLottieView?
    init(_ value: HybridNativeLottieView) { self.value = value }
  }

  private static var views: [WeakView] = []
  private static var compactAt = 64
  static var mainThreadLoads = 0
  static var mainThreadLoadMs = 0.0
  static var backgroundLoads = 0
  static var cacheHits = 0
  static var compositionsShown = 0
  static var failures = 0
  static var loadsAbandoned = 0
  static var staleResultsDropped = 0

  static func register(_ view: HybridNativeLottieView) {
    guard enabled else { return }
    views.append(WeakView(view))
    // Compact now and then, so registering stays cheap while many views come and go.
    if views.count >= compactAt {
      views.removeAll { $0.value == nil }
      compactAt = max(64, views.count * 2)
    }
  }

  /// Runs `load` and counts it as a main-thread load with its duration.
  static func timeMainThreadLoad<T>(_ load: () throws -> T) rethrows -> T {
    guard enabled else { return try load() }
    let start = CACurrentMediaTime()
    defer {
      mainThreadLoads += 1
      mainThreadLoadMs += (CACurrentMediaTime() - start) * 1000
    }
    return try load()
  }

  static func count(_ counter: inout Int) {
    if enabled { counter += 1 }
  }

  static func stats() -> LottieDebugStats {
    var alive = 0, inWindow = 0, visible = 0, playing = 0, playingNotVisible = 0
    if enabled {
      views.removeAll { $0.value == nil }
      for entry in views {
        guard let view = entry.value else { continue }
        alive += 1
        let container = view.view
        let isVisible = isShown(container)
        if container.window != nil { inWindow += 1 }
        if isVisible { visible += 1 }
        if view.view.animationView.isAnimationPlaying {
          playing += 1
          if !isVisible { playingNotVisible += 1 }
        }
      }
    }
    return LottieDebugStats(
      viewsAlive: Double(alive),
      viewsInWindow: Double(inWindow),
      viewsVisible: Double(visible),
      viewsPlaying: Double(playing),
      viewsPlayingNotVisible: Double(playingNotVisible),
      mainThreadLoads: Double(mainThreadLoads),
      mainThreadLoadMs: mainThreadLoadMs,
      backgroundLoads: Double(backgroundLoads),
      cacheHits: Double(cacheHits),
      compositionsShown: Double(compositionsShown),
      failures: Double(failures),
      loadsAbandoned: Double(loadsAbandoned),
      staleResultsDropped: Double(staleResultsDropped)
    )
  }

  static func reset() {
    mainThreadLoads = 0
    mainThreadLoadMs = 0
    backgroundLoads = 0
    cacheHits = 0
    compositionsShown = 0
    failures = 0
    loadsAbandoned = 0
    staleResultsDropped = 0
  }

  /// In a window, not hidden or transparent up the tree, and with some part inside every clipping
  /// ancestor (a list's cells outside its bounds are clipped) and the window. Like Android's
  /// `getGlobalVisibleRect`, this does not check whether other views cover it.
  private static func isShown(_ view: UIView) -> Bool {
    guard let window = view.window, !view.bounds.isEmpty else { return false }
    var rect = view.convert(view.bounds, to: window)
    var current: UIView? = view
    while let candidate = current {
      if candidate.isHidden || candidate.alpha <= 0.01 { return false }
      if candidate !== view, candidate.clipsToBounds {
        rect = rect.intersection(candidate.convert(candidate.bounds, to: window))
      }
      current = candidate.superview
    }
    rect = rect.intersection(window.bounds)
    return !rect.isNull && !rect.isEmpty
  }
}

final class HybridLottieDebug: HybridLottieDebugSpec {
  var isEnabled: Bool { LottieDebugCounters.enabled }

  func getStats() throws -> LottieDebugStats {
    LottieDebugCounters.stats()
  }

  func resetCounters() throws {
    LottieDebugCounters.reset()
  }
}
