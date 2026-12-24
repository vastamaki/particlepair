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
      Events("onReady", "onFailure")
      Prop("identifier") { (view: ParticleBallView, value: String?) in view.identifier = value }
      Prop("colors") { (view: ParticleBallView, value: [UIColor]?) in view.tints = value ?? [] }
      Prop("paused") { (view: ParticleBallView, value: Bool?) in view.paused = value ?? false }
      Prop("calm") { (view: ParticleBallView, value: Bool?) in view.calm = value ?? false }
    }

    View(ParticleScannerView.self) {
      ViewName("ParticleScannerView")
      Events("onLive", "onStatus", "onFound", "onFailure")
      Prop("active") { (view: ParticleScannerView, value: Bool?) in view.active = value ?? false }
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
