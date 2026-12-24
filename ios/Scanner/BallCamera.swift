import AVFoundation
import Foundation

struct ScanReport {
  let status: ScanStatus
  let ballSize: Double?
  let milliseconds: Double
}

enum BallCameraError: String, Error {
  case noCamera
  case notAuthorized
  case setupFailed
}

final class BallCamera: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  // the main lens can't focus closer than 15 to 24 cm, so make the ball large enough from there.
  // don't use the dual wide camera for this, reading failed on an iPhone when it could switch lenses
  private static let zoom = 1.4

  let session = AVCaptureSession()
  var onLive: (() -> Void)?
  var onReport: ((ScanReport) -> Void)?
  var onFailure: ((String) -> Void)?

  private let sessionQueue = DispatchQueue(label: "particle-pair.camera", qos: .userInitiated)
  private let readerQueue = DispatchQueue(label: "particle-pair.reader", qos: .userInitiated)
  private let reader = PairReader()
  private var reading = false
  private var configured = false
  private var wanted = false

  override init() {
    super.init()
    NotificationCenter.default.addObserver(
      self, selector: #selector(sessionFailed),
      name: AVCaptureSession.runtimeErrorNotification, object: session)
  }

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  func read() {
    readerQueue.async {
      self.reader.reset()
      self.reading = true
    }
    start()
  }

  func pause() {
    readerQueue.async { self.reading = false }
  }

  private func start() {
    sessionQueue.async {
      self.wanted = true
      do {
        try self.configure()
        if !self.session.isRunning { self.session.startRunning() }
        if self.session.isRunning { DispatchQueue.main.async { self.onLive?() } }
      } catch {
        self.report(failure: (error as? BallCameraError ?? .setupFailed).rawValue)
      }
    }
  }

  func stop() {
    pause()
    sessionQueue.async {
      self.wanted = false
      if self.session.isRunning { self.session.stopRunning() }
    }
  }

  private func configure() throws {
    if configured { return }
    guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
      throw BallCameraError.notAuthorized
    }
    guard let camera = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
    else { throw BallCameraError.noCamera }
    let input = try AVCaptureDeviceInput(device: camera)
    let output = AVCaptureVideoDataOutput()
    output.alwaysDiscardsLateVideoFrames = true
    output.videoSettings = [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    ]
    output.setSampleBufferDelegate(self, queue: readerQueue)

    try connect(input, output)
    configured = true
    prepare(camera)
  }

  private func connect(_ input: AVCaptureDeviceInput, _ output: AVCaptureVideoDataOutput) throws {
    session.beginConfiguration()
    defer { session.commitConfiguration() }
    session.automaticallyConfiguresApplicationAudioSession = false
    session.sessionPreset = session.canSetSessionPreset(.hd1920x1080) ? .hd1920x1080 : .high
    guard session.canAddInput(input) else { throw BallCameraError.setupFailed }
    session.addInput(input)
    guard session.canAddOutput(output) else {
      session.removeInput(input)
      throw BallCameraError.setupFailed
    }
    session.addOutput(output)
  }

  private func prepare(_ camera: AVCaptureDevice) {
    guard (try? camera.lockForConfiguration()) != nil else { return }
    defer { camera.unlockForConfiguration() }
    camera.videoZoomFactor = min(Self.zoom, camera.maxAvailableVideoZoomFactor)
    let center = CGPoint(x: 0.5, y: 0.5)
    if camera.isFocusPointOfInterestSupported { camera.focusPointOfInterest = center }
    if camera.isFocusModeSupported(.continuousAutoFocus) { camera.focusMode = .continuousAutoFocus }
    if camera.isExposurePointOfInterestSupported { camera.exposurePointOfInterest = center }
    if camera.isExposureModeSupported(.continuousAutoExposure) {
      camera.exposureMode = .continuousAutoExposure
    }
  }

  @objc private func sessionFailed(_ notification: Notification) {
    let error = notification.userInfo?[AVCaptureSessionErrorKey] as? AVError
    sessionQueue.async {
      guard self.wanted else { return }
      if error?.code == .mediaServicesWereReset {
        self.session.startRunning()
      } else {
        self.report(failure: BallCameraError.setupFailed.rawValue)
      }
    }
  }

  private func report(failure: String) {
    DispatchQueue.main.async { self.onFailure?(failure) }
  }

  func captureOutput(
    _ output: AVCaptureOutput, didOutput sampleBuffer: CMSampleBuffer,
    from connection: AVCaptureConnection
  ) {
    guard reading, let buffer = CMSampleBufferGetImageBuffer(sampleBuffer),
      let image = Self.center(of: buffer)
    else { return }
    let started = DispatchTime.now().uptimeNanoseconds
    let time = CMSampleBufferGetPresentationTimeStamp(sampleBuffer).seconds
    let status = reader.read(image, time: time)
    let spent = Double(DispatchTime.now().uptimeNanoseconds - started) / 1_000_000
    if case .found = status { reading = false }
    let report = ScanReport(
      status: status, ballSize: reader.ballRadius.map { 2 * $0 / Double(image.width) },
      milliseconds: spent)
    DispatchQueue.main.async { self.onReport?(report) }
  }

  private static func center(of buffer: CVPixelBuffer) -> GrayImage? {
    guard CVPixelBufferLockBaseAddress(buffer, .readOnly) == kCVReturnSuccess else { return nil }
    defer { CVPixelBufferUnlockBaseAddress(buffer, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddressOfPlane(buffer, 0) else { return nil }
    let width = CVPixelBufferGetWidthOfPlane(buffer, 0)
    let height = CVPixelBufferGetHeightOfPlane(buffer, 0)
    let stride = CVPixelBufferGetBytesPerRowOfPlane(buffer, 0)
    let side = min(width, height)
    guard side > 0 else { return nil }
    let source = base.assumingMemoryBound(to: UInt8.self)
      + (height - side) / 2 * stride + (width - side) / 2
    let pixels = Storage<UInt8>(repeating: 0, count: side * side)
    for row in 0..<side {
      (pixels.base + row * side).update(from: source + row * stride, count: side)
    }
    return GrayImage(width: side, height: side, pixels: pixels)
  }
}
