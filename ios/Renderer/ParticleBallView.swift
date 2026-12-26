import ExpoModulesCore
import Metal
import UIKit

final class ParticleBallView: ExpoView {
  let onReady = EventDispatcher()
  let onFailure = EventDispatcher()
  let onQuality = EventDispatcher()
  let onPace = EventDispatcher()

  struct Design: Equatable {
    var identifier: String?
    var look: String?
    var strength = 1.0
    var colors: [UIColor] = []
  }

  // call refresh() once the props are set
  var design = Design()
  var quality: Double? {
    didSet { if quality != oldValue { pacer = FramePacer(quality: quality) } }
  }
  var spin = WaveLayout.spin
  var framesPerSecond = ParticleBallView.usualRate {
    didSet { if framesPerSecond != oldValue { setFrameRate() } }
  }
  var maximumPixels = ParticleBallView.usualPixels {
    didSet { if maximumPixels != oldValue { setNeedsLayout() } }
  }
  var tellsPace = false
  var paused = false {
    didSet { if paused != oldValue { updateDisplayLink() } }
  }

  static let usualRate = 60.0
  static let usualPixels = 4_000_000.0

  private static let work = DispatchQueue(label: "particle-pair.ball", qos: .userInitiated)
  private static let largestScale: CGFloat = 2
  private static let startTime = 4.0
  private static let longestStep = 0.25
  private static let paceInterval = 1.0
  // more would make the main thread wait for the graphics card
  private static let mostInFlight = 2
  // #58a6ff
  private static let blue = ParticleBallView.light(
    UIColor(red: 88 / 255, green: 166 / 255, blue: 1, alpha: 1))!

  private var renderer: BallRenderer?
  private var shown = Design()
  private var shownQuality = 1.0
  private var look = BallLook.nebula
  private var tints: [BallLook.Tint] = []
  private var pacer = FramePacer(quality: nil)
  private var refreshing = false
  private var inFlight = 0
  private var lastPace: CFTimeInterval = 0
  private var displayLink: CADisplayLink?
  private var clock = ParticleBallView.startTime
  private var lastFrame: CFTimeInterval?
  private var starting = false
  private var failed = false
  private var foreground = true
  private var calm = UIAccessibility.isReduceMotionEnabled

  override class var layerClass: AnyClass { CAMetalLayer.self }
  private var metalLayer: CAMetalLayer { layer as! CAMetalLayer }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    clipsToBounds = true
    metalLayer.isOpaque = true
    metalLayer.backgroundColor = UIColor.black.cgColor
    metalLayer.pixelFormat = .bgra8Unorm
    metalLayer.framebufferOnly = true
    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(leaveForeground),
      name: UIApplication.willResignActiveNotification, object: nil)
    center.addObserver(
      self, selector: #selector(enterForeground),
      name: UIApplication.didBecomeActiveNotification, object: nil)
    center.addObserver(
      self, selector: #selector(readReduceMotion),
      name: UIAccessibility.reduceMotionStatusDidChangeNotification, object: nil)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let scale = min(window?.screen.scale ?? Self.largestScale, Self.largestScale)
    var size = CGSize(
      width: (bounds.width * scale).rounded(), height: (bounds.height * scale).rounded())
    let over = (size.width * size.height / max(1, maximumPixels)).squareRoot()
    if over > 1 {
      size.width = max(1, (size.width / over).rounded(.down))
      size.height = max(1, (size.height / over).rounded(.down))
    }
    metalLayer.contentsScale = scale
    if size.width >= 1, size.height >= 1 { metalLayer.drawableSize = size }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window != nil {
      foreground = UIApplication.shared.applicationState != .background
      start()
    }
    updateDisplayLink()
  }

  @objc private func leaveForeground() {
    foreground = false
    updateDisplayLink()
  }

  @objc private func enterForeground() {
    foreground = true
    updateDisplayLink()
  }

  @objc private func readReduceMotion() {
    calm = UIAccessibility.isReduceMotionEnabled
  }

  private func start() {
    guard renderer == nil, !starting, !failed else { return }
    guard let device = MTLCreateSystemDefaultDevice() else { return fail("unavailable") }
    starting = true
    metalLayer.device = device
    let format = metalLayer.pixelFormat
    let design = design
    let look = BallLook.named(design.look)
    let quality = pacer.quality
    Self.work.async { [weak self] in
      let result = Result {
        try BallRenderer(device: device, outputFormat: format, look: look, quality: quality)
      }
      DispatchQueue.main.async {
        guard let self else { return }
        self.starting = false
        switch result {
        case .success(let renderer):
          self.renderer = renderer
          self.shownQuality = quality
          self.apply(Design(look: design.look, strength: design.strength, colors: design.colors))
          self.refresh()
          self.updateDisplayLink()
          self.onReady()
        case .failure(let error):
          self.fail(String(describing: error))
        }
      }
    }
  }

  private func fail(_ reason: String) {
    guard !failed else { return }
    failed = true
    renderer = nil
    updateDisplayLink()
    onFailure(["reason": reason])
  }

  // makes what's new off the main thread, the ball stays as it was until all of it is ready
  func refresh() {
    guard let renderer, !refreshing else { return }
    let next = design
    let quality = pacer.quality
    let look = BallLook.named(next.look)
    let newSparks = look.clouds != self.look.clouds || quality != shownQuality
    let newShape = next.look != shown.look || next.strength != shown.strength
    guard newSparks || newShape || next.identifier != shown.identifier else { return apply(next) }
    refreshing = true
    let code = next.identifier.flatMap(PairCode.identifier(fromBase64URL:))
    let newField = newShape || next.identifier != shown.identifier
    let device = renderer.device
    Self.work.async { [weak self] in
      let result = Result {
        (
          sparks: newSparks ? try BallRenderer.sparks(device, look, quality: quality) : nil,
          field: newField ? CodeField.bake(code, depth: min(0.9, look.depth * next.strength)) : nil
        )
      }
      DispatchQueue.main.async {
        guard let self else { return }
        self.refreshing = false
        do {
          let made = try result.get()
          if let sparks = made.sparks {
            renderer.show(sparks: sparks)
            self.shownQuality = quality
            self.pacer.restart()
          }
          if let field = made.field {
            // no melt on a look change
            if newShape {
              try renderer.show(field: field)
            } else {
              try renderer.melt(into: field, at: self.clock)
            }
          }
          self.apply(next)
          self.refresh()
        } catch {
          self.fail(String(describing: error))
        }
      }
    }
  }

  private func apply(_ design: Design) {
    shown = design
    look = BallLook.named(design.look)
    tints = look.tints(design.colors.compactMap(Self.light), fallback: Self.blue)
  }

  private func updateDisplayLink() {
    let running = window != nil && foreground && !paused && renderer != nil
    if running, displayLink == nil {
      let link = CADisplayLink(target: DisplayLinkTarget(self), selector: #selector(DisplayLinkTarget.tick))
      displayLink = link
      setFrameRate()
      link.add(to: .main, forMode: .common)
    } else if !running {
      displayLink?.invalidate()
      displayLink = nil
      lastFrame = nil
    }
  }

  private func setFrameRate() {
    let most = Float(min(max(1, framesPerSecond), 120))
    displayLink?.preferredFrameRateRange = CAFrameRateRange(
      minimum: min(30, most), maximum: most, preferred: most)
  }

  fileprivate func drawFrame(at timestamp: CFTimeInterval) {
    guard let renderer, bounds.width >= 1, bounds.height >= 1, inFlight < Self.mostInFlight
    else { return }
    let pause = 1 / max(1, framesPerSecond)
    // minus a bit so a screen at exactly this rate isn't halved
    if let lastFrame, timestamp - lastFrame < pause - 0.0015 { return }
    let gap = lastFrame.map { min(Self.longestStep, max(0, timestamp - $0)) } ?? 0
    lastFrame = timestamp
    clock += gap
    if gap > 0, pacer.add(gap: gap, pause: pause) {
      onQuality(["quality": pacer.quality])
      refresh()
    }
    if tellsPace, timestamp - lastPace >= Self.paceInterval {
      lastPace = timestamp
      onPace(["fps": pacer.framesPerSecond])
    }
    autoreleasepool {
      guard let drawable = metalLayer.nextDrawable() else { return }
      do {
        inFlight += 1
        try renderer.draw(
          into: drawable, time: clock, look: look, tints: tints, spin: spin, calm: calm
        ) { [weak self] in
          DispatchQueue.main.async { self?.inFlight -= 1 }
        }
      } catch {
        fail(String(describing: error))
      }
    }
  }

  // linear light, brightest channel 1, nil for black
  private static func light(_ color: UIColor) -> SIMD3<Float>? {
    var red: CGFloat = 0
    var green: CGFloat = 0
    var blue: CGFloat = 0
    guard color.getRed(&red, green: &green, blue: &blue, alpha: nil) else { return nil }
    let light = SIMD3<Float>(
      [red, green, blue].map { channel in
        let value = min(1, max(0, Double(channel)))
        return Float(value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4))
      })
    return light.max() > 0 ? light / light.max() : nil
  }
}

private final class DisplayLinkTarget: NSObject {
  private weak var view: ParticleBallView?

  init(_ view: ParticleBallView) {
    self.view = view
  }

  @objc func tick(_ link: CADisplayLink) {
    guard let view else { return link.invalidate() }
    view.drawFrame(at: link.timestamp)
  }
}
