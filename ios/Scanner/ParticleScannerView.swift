import AVFoundation
import ExpoModulesCore
import UIKit

final class ParticleScannerView: ExpoView {
  let onLive = EventDispatcher()
  let onStatus = EventDispatcher()
  let onFound = EventDispatcher()
  let onExposure = EventDispatcher()
  let onFailure = EventDispatcher()

  var active = false {
    didSet { if active != oldValue { update() } }
  }
  var spin = WaveLayout.spin {
    didSet {
      guard spin != oldValue else { return }
      camera.setSpin(spin)
      if reading { camera.read() }
    }
  }
  var exposure: Double? {
    didSet { if exposure != oldValue { camera.setExposure(exposure) } }
  }

  private static let statusInterval: CFTimeInterval = 0.1

  private let camera = BallCamera()
  private var reading = false
  private var lastState = ""
  private var lastReport: CFTimeInterval = 0

  override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }
  private var previewLayer: AVCaptureVideoPreviewLayer { layer as! AVCaptureVideoPreviewLayer }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    clipsToBounds = true
    previewLayer.backgroundColor = UIColor.black.cgColor
    previewLayer.videoGravity = .resizeAspectFill
    previewLayer.session = camera.session
    camera.onLive = { [weak self] in self?.onLive() }
    camera.onReport = { [weak self] in self?.handle($0) }
    camera.onExposure = { [weak self] in self?.handle($0) }
    camera.onFailure = { [weak self] reason in
      guard let self, self.window != nil else { return }
      self.onFailure(["reason": reason])
    }
  }

  deinit {
    camera.stop()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    update()
  }

  private func update() {
    let wanted = active && window != nil
    if wanted != reading {
      reading = wanted
      if wanted {
        lastState = ""
        lastReport = 0
        camera.read()
      } else {
        camera.pause()
      }
    }
    if window == nil {
      camera.stop()
    } else if !wanted {
      camera.start()
    }
  }

  private func handle(_ report: ExposureReport) {
    var answer: [String: Any] = [
      "minimum": report.range.lowerBound, "maximum": report.range.upperBound,
    ]
    if let set = report.set { answer["set"] = set }
    if let error = report.error { answer["error"] = error }
    onExposure(answer)
  }

  private func handle(_ report: ScanReport) {
    guard reading else { return }
    let state: String
    let progress: Double
    switch report.status {
    case .found(let identifier):
      onFound(["identifier": PairCode.base64URL(identifier), "frames": report.frames])
      return
    case .searching:
      state = "searching"
      progress = 0
    case .reading(let value):
      state = "reading"
      progress = value
    }
    let now = CACurrentMediaTime()
    guard state != lastState || now - lastReport >= Self.statusInterval else { return }
    lastState = state
    lastReport = now
    onStatus([
      "state": state, "progress": progress, "ballSize": report.ballSize ?? 0,
      "milliseconds": report.milliseconds,
    ])
  }
}
