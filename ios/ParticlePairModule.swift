import AVFoundation
import ExpoModulesCore

public class ParticlePairModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ParticlePair")

    Function("getCameraAccess") { () -> String in Self.cameraAccess() }

    AsyncFunction("requestCameraAccess") { () async -> String in
      _ = await AVCaptureDevice.requestAccess(for: .video)
      return Self.cameraAccess()
    }

    View(ParticleBallView.self) {
      ViewName("ParticleBallView")
      Events("onReady", "onFailure", "onQuality", "onPace")
      Prop("identifier") { (view: ParticleBallView, value: String?) in
        view.design.identifier = value
      }
      Prop("look") { (view: ParticleBallView, value: String?) in view.design.look = value }
      Prop("strength") { (view: ParticleBallView, value: Double?) in
        view.design.strength = value.finite ?? 1
      }
      Prop("colors") { (view: ParticleBallView, value: [UIColor]?) in
        view.design.colors = value ?? []
      }
      Prop("spin") { (view: ParticleBallView, value: Double?) in
        view.spin = value.finite ?? WaveLayout.spin
      }
      Prop("quality") { (view: ParticleBallView, value: Double?) in view.quality = value.finite }
      Prop("framesPerSecond") { (view: ParticleBallView, value: Double?) in
        view.framesPerSecond = value.finite ?? ParticleBallView.usualRate
      }
      Prop("maximumPixels") { (view: ParticleBallView, value: Double?) in
        view.maximumPixels = value.finite ?? ParticleBallView.usualPixels
      }
      Prop("tellsPace") { (view: ParticleBallView, value: Bool?) in
        view.tellsPace = value ?? false
      }
      Prop("paused") { (view: ParticleBallView, value: Bool?) in view.paused = value ?? false }
      Prop("calm") { (view: ParticleBallView, value: Bool?) in view.calm = value ?? false }
      OnViewDidUpdateProps { (view: ParticleBallView) in view.refresh() }
    }

    View(ParticleScannerView.self) {
      ViewName("ParticleScannerView")
      Events("onLive", "onStatus", "onFound", "onExposure", "onFailure")
      Prop("active") { (view: ParticleScannerView, value: Bool?) in view.active = value ?? false }
      Prop("spin") { (view: ParticleScannerView, value: Double?) in
        view.spin = value.finite ?? WaveLayout.spin
      }
      Prop("exposure") { (view: ParticleScannerView, value: Double?) in
        view.exposure = value.finite
      }
    }
  }

  private static func cameraAccess() -> String {
    switch AVCaptureDevice.authorizationStatus(for: .video) {
    case .authorized: "granted"
    case .notDetermined: "undetermined"
    default: "denied"
    }
  }
}

extension Double? {
  fileprivate var finite: Double? { flatMap { $0.isFinite ? $0 : nil } }
}
