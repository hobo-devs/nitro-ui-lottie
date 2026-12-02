internal import NitroModules
internal import QuartzCore
internal import UIKit

/// Frame intervals, dropped frames and main-thread busy time over one window of time.
private struct FrameWindow {
  let start: CFTimeInterval
  let busyStart: Double
  var intervals: [Double] = []
  var dropped = 0

  init(start: CFTimeInterval, busyStart: Double) {
    self.start = start
    self.busyStart = busyStart
  }

  func stats(end: CFTimeInterval, busyEnd: Double, refreshRate: Double) -> FrameStats {
    let duration = max(end - start, 0.001)
    let sorted = intervals.sorted()
    func percentile(_ p: Double) -> Double {
      guard !sorted.isEmpty else { return 0 }
      let index = min(sorted.count - 1, Int((Double(sorted.count - 1) * p).rounded()))
      return sorted[index] * 1000
    }
    return FrameStats(
      durationMs: duration * 1000,
      refreshRate: refreshRate,
      frames: Double(intervals.count),
      fps: Double(intervals.count) / duration,
      droppedFrames: Double(dropped),
      p50FrameMs: percentile(0.5),
      p95FrameMs: percentile(0.95),
      maxFrameMs: (sorted.last ?? 0) * 1000,
      mainThreadBusyPercent: min(100, (busyEnd - busyStart) / duration * 100)
    )
  }
}

// The SDK types the observer's activity as `CFRunLoopActivity` or as its raw `CFOptionFlags`.
private func activityValue(_ activity: CFRunLoopActivity) -> UInt { activity.rawValue }
private func activityValue(_ activity: UInt) -> UInt { activity }

/// One monitor for the process. Everything runs on the main thread.
private final class PerfMonitor: NSObject {
  static let shared = PerfMonitor()

  private var users = 0
  private var link: CADisplayLink?
  private var observer: CFRunLoopObserver?
  private var lastTimestamp: CFTimeInterval?
  private var second: FrameWindow?
  private(set) var lastSecond = FrameWindow(start: 0, busyStart: 0).stats(end: 1, busyEnd: 0, refreshRate: 60)
  private var recording: FrameWindow?
  private var memoryAtRecordingStart = 0.0

  private var busyTotal = 0.0
  private var busySince: CFTimeInterval?

  private weak var scrollTarget: UIScrollView?
  private var scrollSpeed = 0.0
  private var scrollDistance = 0.0
  private var scrollStartOffset = 0.0

  var refreshRate: Double { Double(UIScreen.main.maximumFramesPerSecond) }
  var isAutoScrolling: Bool { scrollTarget != nil }

  func start() {
    users += 1
    guard link == nil else { return }
    let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
    let rate = Float(UIScreen.main.maximumFramesPerSecond)
    link.preferredFrameRateRange = CAFrameRateRange(minimum: rate, maximum: rate, preferred: rate)
    link.add(to: .main, forMode: .common)
    self.link = link
    // Busy time: from the run loop waking up until it goes to sleep again.
    let observer = CFRunLoopObserverCreateWithHandler(
      nil, CFRunLoopActivity.afterWaiting.rawValue | CFRunLoopActivity.beforeWaiting.rawValue, true, 0
    ) { [weak self] _, activity in
      guard let self else { return }
      let now = CACurrentMediaTime()
      if activityValue(activity) == CFRunLoopActivity.afterWaiting.rawValue {
        self.busySince = now
      } else if let since = self.busySince {
        self.busyTotal += now - since
        self.busySince = nil
      }
    }
    CFRunLoopAddObserver(CFRunLoopGetMain(), observer, .commonModes)
    self.observer = observer
    busySince = CACurrentMediaTime()
    lastTimestamp = nil
    second = FrameWindow(start: CACurrentMediaTime(), busyStart: busyNow())
  }

  func stop() {
    users = max(0, users - 1)
    guard users == 0 else { return }
    link?.invalidate()
    link = nil
    if let observer {
      CFRunLoopRemoveObserver(CFRunLoopGetMain(), observer, .commonModes)
    }
    observer = nil
    busySince = nil
    second = nil
    stopAutoScroll()
  }

  private func busyNow() -> Double {
    busyTotal + (busySince.map { CACurrentMediaTime() - $0 } ?? 0)
  }

  @objc private func tick(_ link: CADisplayLink) {
    let now = link.timestamp
    defer { lastTimestamp = now }
    guard let last = lastTimestamp else { return }
    let interval = now - last
    let period = 1 / refreshRate
    let missed = max(0, Int((interval / period).rounded()) - 1)
    second?.intervals.append(interval)
    second?.dropped += missed
    recording?.intervals.append(interval)
    recording?.dropped += missed
    if let current = second, now - current.start >= 1 {
      lastSecond = current.stats(end: now, busyEnd: busyNow(), refreshRate: refreshRate)
      second = FrameWindow(start: now, busyStart: busyNow())
    }
    scroll(by: interval)
  }

  func startRecording() {
    start()
    memoryAtRecordingStart = Self.memoryMB()
    recording = FrameWindow(start: CACurrentMediaTime(), busyStart: busyNow())
  }

  func stopRecording() -> RecordingStats {
    guard let window = recording else {
      let empty = FrameWindow(start: CACurrentMediaTime(), busyStart: busyNow())
      return RecordingStats(frames: empty.stats(end: CACurrentMediaTime(), busyEnd: busyNow(), refreshRate: refreshRate), memoryStartMB: 0, memoryEndMB: 0)
    }
    recording = nil
    let frames = window.stats(end: CACurrentMediaTime(), busyEnd: busyNow(), refreshRate: refreshRate)
    let result = RecordingStats(frames: frames, memoryStartMB: memoryAtRecordingStart, memoryEndMB: Self.memoryMB())
    stop()
    return result
  }

  // MARK: Auto-scroll

  func startAutoScroll(_ pointsPerSecond: Double) -> Bool {
    guard let list = Self.findList() else { return false }
    if scrollTarget == nil { start() }
    scrollTarget = list
    scrollSpeed = pointsPerSecond
    scrollDistance = 0
    scrollStartOffset = list.contentOffset.y
    return true
  }

  @discardableResult
  func stopAutoScroll() -> Double {
    guard scrollTarget != nil else { return scrollDistance }
    scrollTarget = nil
    stop()
    return scrollDistance
  }

  private func scroll(by interval: CFTimeInterval) {
    guard let list = scrollTarget else { return }
    scrollDistance += scrollSpeed * interval
    let maxOffset = max(
      -list.adjustedContentInset.top,
      list.contentSize.height + list.adjustedContentInset.bottom - list.bounds.height
    )
    let offset = min(scrollStartOffset + scrollDistance, maxOffset)
    list.contentOffset = CGPoint(x: list.contentOffset.x, y: offset)
    if offset >= maxOffset {
      stopAutoScroll()
    }
  }

  func scrollListToTop() -> Bool {
    guard let list = Self.findList() else { return false }
    list.setContentOffset(CGPoint(x: list.contentOffset.x, y: -list.adjustedContentInset.top), animated: false)
    return true
  }

  /// The visible `UICollectionView` with the largest on-screen area.
  private static func findList() -> UIScrollView? {
    var best: (view: UIScrollView, area: CGFloat)?
    func visit(_ view: UIView, in window: UIWindow) {
      if view.isHidden || view.alpha <= 0.01 { return }
      if let list = view as? UICollectionView {
        let frame = list.convert(list.bounds, to: window).intersection(window.bounds)
        let area = frame.isNull ? 0 : frame.width * frame.height
        if area > (best?.area ?? 0) { best = (list, area) }
      }
      for subview in view.subviews { visit(subview, in: window) }
    }
    for scene in UIApplication.shared.connectedScenes {
      guard let scene = scene as? UIWindowScene else { continue }
      for window in scene.windows where !window.isHidden {
        visit(window, in: window)
      }
    }
    return best?.view
  }

  // MARK: Memory

  /// `phys_footprint`, the number Xcode's memory gauge shows, in MB.
  static func memoryMB() -> Double {
    var info = task_vm_info_data_t()
    var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
    let result = withUnsafeMutablePointer(to: &info) { pointer in
      pointer.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
        task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
      }
    }
    guard result == KERN_SUCCESS else { return 0 }
    return Double(info.phys_footprint) / 1_048_576
  }
}

final class HybridPerfHud: HybridPerfHudSpec {
  private var started = 0

  var isAutoScrolling: Bool { PerfMonitor.shared.isAutoScrolling }

  // A `-PerfAutoRun <plan>` launch argument is in the argument domain of the user defaults.
  var autoRunPlan: String? { UserDefaults.standard.string(forKey: "PerfAutoRun") }

  func start() throws {
    started += 1
    PerfMonitor.shared.start()
  }

  func stop() throws {
    guard started > 0 else { return }
    started -= 1
    PerfMonitor.shared.stop()
  }

  func sample() throws -> HudSample {
    HudSample(frames: PerfMonitor.shared.lastSecond, memoryMB: PerfMonitor.memoryMB())
  }

  func startRecording() throws {
    PerfMonitor.shared.startRecording()
  }

  func stopRecording() throws -> RecordingStats {
    PerfMonitor.shared.stopRecording()
  }

  func memoryMB() throws -> Double {
    PerfMonitor.memoryMB()
  }

  func startAutoScroll(pointsPerSecond: Double) throws -> Bool {
    PerfMonitor.shared.startAutoScroll(pointsPerSecond)
  }

  func stopAutoScroll() throws -> Double {
    PerfMonitor.shared.stopAutoScroll()
  }

  func scrollListToTop() throws -> Bool {
    PerfMonitor.shared.scrollListToTop()
  }
}
