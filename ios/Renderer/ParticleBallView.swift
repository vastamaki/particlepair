import ExpoModulesCore
import Metal
import UIKit

final class ParticleBallView: ExpoView {
  let onReady = EventDispatcher()
  let onFailure = EventDispatcher()

  var identifier: String? {
    didSet { if identifier != oldValue { bakeField() } }
  }
  var tints: [UIColor] = [] {
    didSet { colors = Self.lightColors(tints) }
  }
  var calm = false
  var paused = false {
    didSet { if paused != oldValue { updateDisplayLink() } }
  }

  private static let work = DispatchQueue(label: "particle-pair.ball", qos: .userInitiated)
  private static let largestScale: CGFloat = 2
  private static let startTime = 4.0
  private static let longestStep = 0.25

  private var renderer: BallRenderer?
  private var colors = ParticleBallView.lightColors([])
  private var displayLink: CADisplayLink?
  private var clock = ParticleBallView.startTime
  private var lastFrame: CFTimeInterval?
  private var bakeRequest = 0
  private var starting = false
  private var failed = false
  private var foreground = true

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
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    let scale = min(window?.screen.scale ?? Self.largestScale, Self.largestScale)
    let size = CGSize(
      width: (bounds.width * scale).rounded(), height: (bounds.height * scale).rounded())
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

  private func start() {
    guard renderer == nil, !starting, !failed else { return }
    guard let device = MTLCreateSystemDefaultDevice() else { return fail("unavailable") }
    starting = true
    metalLayer.device = device
    let format = metalLayer.pixelFormat
    Self.work.async { [weak self] in
      let result = Result {
        try BallRenderer(device: device, outputFormat: format, identifier: nil)
      }
      DispatchQueue.main.async {
        guard let self else { return }
        self.starting = false
        switch result {
        case .success(let renderer):
          self.renderer = renderer
          self.bakeField()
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

  private func bakeField() {
    guard renderer != nil else { return }
    bakeRequest += 1
    let request = bakeRequest
    let code = identifier.flatMap(PairCode.identifier(fromBase64URL:))
    Self.work.async { [weak self] in
      let field = CodeField.bake(code)
      DispatchQueue.main.async {
        guard let self, request == self.bakeRequest, let renderer = self.renderer else { return }
        do {
          try renderer.show(field: field, at: self.clock)
        } catch {
          self.fail(String(describing: error))
        }
      }
    }
  }

  private func updateDisplayLink() {
    let running = window != nil && foreground && !paused && renderer != nil
    if running, displayLink == nil {
      let link = CADisplayLink(target: DisplayLinkTarget(self), selector: #selector(DisplayLinkTarget.tick))
      link.preferredFrameRateRange = CAFrameRateRange(minimum: 30, maximum: 60, preferred: 60)
      link.add(to: .main, forMode: .common)
      displayLink = link
    } else if !running {
      displayLink?.invalidate()
      displayLink = nil
      lastFrame = nil
    }
  }

  fileprivate func drawFrame(at timestamp: CFTimeInterval) {
    guard let renderer, bounds.width >= 1, bounds.height >= 1 else { return }
    if let lastFrame { clock += min(Self.longestStep, max(0, timestamp - lastFrame)) }
    lastFrame = timestamp
    autoreleasepool {
      guard let drawable = metalLayer.nextDrawable() else { return }
      do {
        try renderer.draw(into: drawable, time: clock, colors: colors, calm: calm)
      } catch {
        fail(String(describing: error))
      }
    }
  }

  private static func lightColors(_ tints: [UIColor]) -> [SIMD3<Float>] {
    let fallback: [SIMD3<Float>] = [
      SIMD3(0.08, 0.9, 0.74), SIMD3(1, 0.16, 0.62), SIMD3(0.22, 0.42, 1),
    ]
    let converted = tints.compactMap { tint -> SIMD3<Float>? in
      var red: CGFloat = 0
      var green: CGFloat = 0
      var blue: CGFloat = 0
      guard tint.getRed(&red, green: &green, blue: &blue, alpha: nil) else { return nil }
      let light = SIMD3<Float>(
        [red, green, blue].map { channel in
          let value = min(1, max(0, Double(channel)))
          return Float(value <= 0.04045 ? value / 12.92 : pow((value + 0.055) / 1.055, 2.4))
        })
      return light.max() > 0 ? light / light.max() : nil
    }
    return converted.isEmpty ? fallback : (0..<3).map { converted[$0 % converted.count] }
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
