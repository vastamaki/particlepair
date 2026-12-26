// port of src/render/webgl/index.ts and src/render/even.ts

import Accelerate
import Metal
import QuartzCore

enum BallRendererError: Error {
  case unavailable
}

struct SparkSet {
  let sparks: MTLBuffer
  let clouds: [SparkCloud]
}

final class BallRenderer {
  static let meltDuration = 0.6

  private static let evenSide = 128
  private static let evenRings = 64
  private static let bloomLevels = 7
  private static let lightFormat = MTLPixelFormat.rgba16Float

  let device: MTLDevice
  private let queue: MTLCommandQueue
  private let sky: MTLRenderPipelineState
  private let spark: MTLRenderPipelineState
  private let gather: MTLRenderPipelineState
  private let blur: MTLRenderPipelineState
  private let ring: MTLRenderPipelineState
  private let shrink: MTLRenderPipelineState
  private let grow: MTLRenderPipelineState
  private let lens: MTLRenderPipelineState
  private var sparkSet: SparkSet
  private let coarse: MTLTexture
  private let half: MTLTexture
  private let rings: MTLTexture
  private var scene: MTLTexture?
  private var levels: [MTLTexture] = []
  private var field: MTLTexture
  private var from: [Float]
  private var shown: [Float]
  private var meltStart = -Double.infinity

  init(device: MTLDevice, outputFormat: MTLPixelFormat, look: BallLook, quality: Double) throws {
    guard let queue = device.makeCommandQueue() else { throw BallRendererError.unavailable }
    let library = try device.makeLibrary(source: BallShaders.source, options: nil)
    func pipeline(
      _ vertex: String, _ fragment: String, format: MTLPixelFormat = BallRenderer.lightFormat,
      additive: Bool = false
    ) throws -> MTLRenderPipelineState {
      let descriptor = MTLRenderPipelineDescriptor()
      descriptor.vertexFunction = library.makeFunction(name: vertex)
      descriptor.fragmentFunction = library.makeFunction(name: fragment)
      guard let attachment = descriptor.colorAttachments[0] else {
        throw BallRendererError.unavailable
      }
      attachment.pixelFormat = format
      if additive {
        attachment.isBlendingEnabled = true
        attachment.sourceRGBBlendFactor = .one
        attachment.destinationRGBBlendFactor = .one
        attachment.sourceAlphaBlendFactor = .one
        attachment.destinationAlphaBlendFactor = .one
      }
      return try device.makeRenderPipelineState(descriptor: descriptor)
    }
    sky = try pipeline("quadVertex", "skyFragment")
    spark = try pipeline("sparkVertex", "sparkFragment", additive: true)
    gather = try pipeline("quadVertex", "gatherFragment")
    blur = try pipeline("quadVertex", "blurFragment")
    ring = try pipeline("quadVertex", "ringFragment")
    shrink = try pipeline("quadVertex", "shrinkFragment")
    grow = try pipeline("quadVertex", "growFragment", additive: true)
    lens = try pipeline("quadVertex", "lensFragment", format: outputFormat)

    self.device = device
    self.queue = queue
    sparkSet = try Self.sparks(device, look, quality: quality)
    coarse = try Self.target(device, Self.evenSide, Self.evenSide)
    half = try Self.target(device, Self.evenSide, Self.evenSide)
    rings = try Self.target(device, Self.evenRings, 1)
    let field = CodeField.bake(nil, depth: look.depth)
    from = field
    shown = field
    self.field = try Self.fieldTexture(device, from: field, to: field)
  }

  // slow with many sparks, so call it off the main thread
  static func sparks(_ device: MTLDevice, _ look: BallLook, quality: Double) throws -> SparkSet {
    let count = look.clouds.reduce(0) { $0 + SparkCloud.count($1, quality: quality) }
    let floats = count * SparkCloud.floatsPerSpark
    guard
      let buffer = device.makeBuffer(
        length: floats * MemoryLayout<Float>.stride, options: .storageModeShared)
    else { throw BallRendererError.unavailable }
    let clouds = SparkCloud.build(
      look.clouds, quality: quality,
      into: buffer.contents().bindMemory(to: Float.self, capacity: floats))
    return SparkSet(sparks: buffer, clouds: clouds)
  }

  func show(sparks next: SparkSet) {
    sparkSet = next
  }

  func show(field next: [Float]) throws {
    field = try Self.fieldTexture(device, from: next, to: next)
    from = next
    shown = next
  }

  func melt(into next: [Float], at time: Double) throws {
    let melt = transition(at: time)
    let starting =
      melt < 1 ? zip(from, shown).map { $0 + ($1 - $0) * Float(melt) } : shown
    field = try Self.fieldTexture(device, from: starting, to: next)
    from = starting
    shown = next
    meltStart = time
  }

  func draw(
    into layerDrawable: CAMetalDrawable, time: Double, look: BallLook, tints: [BallLook.Tint],
    spin: Double, calm: Bool, finished: @escaping () -> Void
  ) throws {
    let output = layerDrawable.texture
    try resize(width: output.width, height: output.height)
    guard let scene, let commands = queue.makeCommandBuffer() else {
      throw BallRendererError.unavailable
    }
    var uniforms = BallUniforms(
      size: SIMD2(Float(output.width), Float(output.height)), time: time,
      transition: transition(at: time), look: look, tints: tints, spin: spin, calm: calm)
    let uniformLength = MemoryLayout<BallUniforms>.stride

    func pass(
      _ target: MTLTexture, load: MTLLoadAction = .dontCare,
      _ body: (MTLRenderCommandEncoder) -> Void
    ) throws {
      let descriptor = MTLRenderPassDescriptor()
      descriptor.colorAttachments[0].texture = target
      descriptor.colorAttachments[0].loadAction = load
      descriptor.colorAttachments[0].storeAction = .store
      guard let encoder = commands.makeRenderCommandEncoder(descriptor: descriptor) else {
        throw BallRendererError.unavailable
      }
      body(encoder)
      encoder.endEncoding()
    }
    func quad(_ encoder: MTLRenderCommandEncoder) {
      encoder.drawPrimitives(type: .triangle, vertexStart: 0, vertexCount: 3)
    }

    try pass(scene) { encoder in
      encoder.setRenderPipelineState(sky)
      encoder.setFragmentBytes(&uniforms, length: uniformLength, index: 0)
      quad(encoder)
      encoder.setRenderPipelineState(spark)
      encoder.setVertexBuffer(sparkSet.sparks, offset: 0, index: 0)
      encoder.setVertexBytes(&uniforms, length: uniformLength, index: 1)
      encoder.setVertexTexture(field, index: 0)
      for cloud in sparkSet.clouds {
        var values = cloud.uniforms
        encoder.setVertexBytes(&values, length: MemoryLayout<SIMD4<Float>>.stride, index: 2)
        encoder.drawPrimitives(type: .point, vertexStart: cloud.first, vertexCount: cloud.count)
      }
    }
    try pass(coarse) { encoder in
      encoder.setRenderPipelineState(gather)
      encoder.setFragmentBytes(&uniforms, length: uniformLength, index: 0)
      encoder.setFragmentBytes(
        BallLight.table, length: BallLight.table.count * MemoryLayout<Float>.stride, index: 1)
      encoder.setFragmentTexture(scene, index: 0)
      encoder.setFragmentTexture(field, index: 1)
      quad(encoder)
    }
    for (source, target, along) in [
      (coarse, half, SIMD2<Int32>(1, 0)), (half, coarse, SIMD2<Int32>(0, 1)),
    ] {
      try pass(target) { encoder in
        var direction = along
        encoder.setRenderPipelineState(blur)
        encoder.setFragmentBytes(&direction, length: MemoryLayout<SIMD2<Int32>>.stride, index: 0)
        encoder.setFragmentTexture(source, index: 0)
        quad(encoder)
      }
    }
    try pass(rings) { encoder in
      encoder.setRenderPipelineState(ring)
      encoder.setFragmentTexture(coarse, index: 0)
      quad(encoder)
    }

    func scale(
      _ pipeline: MTLRenderPipelineState, from source: MTLTexture, to target: MTLTexture,
      load: MTLLoadAction
    ) throws {
      var sizes = SIMD4<Float>(
        1 / Float(source.width), 1 / Float(source.height), Float(target.width),
        Float(target.height))
      try pass(target, load: load) { encoder in
        encoder.setRenderPipelineState(pipeline)
        encoder.setFragmentBytes(&sizes, length: MemoryLayout<SIMD4<Float>>.stride, index: 0)
        encoder.setFragmentTexture(source, index: 0)
        quad(encoder)
      }
    }
    for index in levels.indices {
      try scale(
        shrink, from: index == 0 ? scene : levels[index - 1], to: levels[index], load: .dontCare)
    }
    for index in levels.indices.dropLast().reversed() {
      try scale(grow, from: levels[index + 1], to: levels[index], load: .load)
    }
    try pass(output) { encoder in
      encoder.setRenderPipelineState(lens)
      encoder.setFragmentBytes(&uniforms, length: uniformLength, index: 0)
      encoder.setFragmentTexture(scene, index: 0)
      encoder.setFragmentTexture(levels[0], index: 1)
      encoder.setFragmentTexture(coarse, index: 2)
      encoder.setFragmentTexture(rings, index: 3)
      quad(encoder)
    }
    commands.addCompletedHandler { _ in finished() }
    commands.present(layerDrawable)
    commands.commit()
  }

  private func transition(at time: Double) -> Double {
    CodeField.smooth((time - meltStart) / Self.meltDuration)
  }

  private func resize(width: Int, height: Int) throws {
    if let scene, scene.width == width, scene.height == height { return }
    scene = try Self.target(device, width, height)
    levels = try (1...Self.bloomLevels).map {
      try Self.target(device, max(1, width >> $0), max(1, height >> $0))
    }
  }

  private static func target(_ device: MTLDevice, _ width: Int, _ height: Int) throws -> MTLTexture {
    let descriptor = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: lightFormat, width: width, height: height, mipmapped: false)
    descriptor.usage = [.renderTarget, .shaderRead]
    descriptor.storageMode = .private
    guard let texture = device.makeTexture(descriptor: descriptor) else {
      throw BallRendererError.unavailable
    }
    return texture
  }

  private static func fieldTexture(
    _ device: MTLDevice, from: [Float], to: [Float]
  ) throws -> MTLTexture {
    let size = CodeField.size
    let descriptor = MTLTextureDescriptor.texture2DDescriptor(
      pixelFormat: .rg16Float, width: size, height: size, mipmapped: false)
    descriptor.usage = .shaderRead
    guard let texture = device.makeTexture(descriptor: descriptor) else {
      throw BallRendererError.unavailable
    }
    var both = [Float](repeating: 0, count: size * size * 2)
    for index in 0..<(size * size) {
      both[2 * index] = from[index]
      both[2 * index + 1] = to[index]
    }
    var halves = [UInt16](repeating: 0, count: both.count)
    let converted = both.withUnsafeMutableBytes { source in
      halves.withUnsafeMutableBytes { target in
        var input = vImage_Buffer(
          data: source.baseAddress, height: vImagePixelCount(size),
          width: vImagePixelCount(size * 2), rowBytes: size * 2 * MemoryLayout<Float>.stride)
        var output = vImage_Buffer(
          data: target.baseAddress, height: vImagePixelCount(size),
          width: vImagePixelCount(size * 2), rowBytes: size * 2 * MemoryLayout<UInt16>.stride)
        return vImageConvert_PlanarFtoPlanar16F(&input, &output, vImage_Flags(kvImageNoFlags))
      }
    }
    guard converted == kvImageNoError else { throw BallRendererError.unavailable }
    texture.replace(
      region: MTLRegionMake2D(0, 0, size, size), mipmapLevel: 0, withBytes: halves,
      bytesPerRow: size * 2 * MemoryLayout<UInt16>.stride)
    return texture
  }
}
