// the iOS reader and the numbers behind the ball on the command line, for src/native/parity.test.ts
import Foundation

func fail() -> Never {
  print("usage: parity read <file> <width> <height> <frames a second> <spin>")
  print("       parity draw <file> <look> <strength> <quality> <id>")
  exit(1)
}

// reads 8-bit gray frames
func read(_ file: String, width: Int, height: Int, rate: Double, spin: Double) -> String {
  guard let recording = FileManager.default.contents(atPath: file) else { fail() }
  let reader = PairReader(spin: spin)
  let size = width * height
  for frame in 0..<(recording.count / size) {
    let pixels = Storage<UInt8>(repeating: 0, count: size)
    recording.copyBytes(to: pixels.base, from: frame * size..<(frame + 1) * size)
    let image = GrayImage(width: width, height: height, pixels: pixels)
    if case .found(let identifier) = reader.read(image, time: Double(frame) / rate) {
      return "\(PairCode.base64URL(identifier)) \(frame + 1)"
    }
  }
  return "none"
}

// writes the code field and then the sparks as floats, answers with the look's numbers
func draw(_ file: String, look: BallLook, strength: Double, quality: Double, id: String) throws -> String {
  var floats = CodeField.bake(
    PairCode.identifier(fromBase64URL: id), depth: min(0.9, look.depth * strength))
  let count = look.clouds.reduce(0) { $0 + SparkCloud.count($1, quality: quality) }
  let field = floats.count
  floats += [Float](repeating: 0, count: count * SparkCloud.floatsPerSpark)
  let clouds = floats.withUnsafeMutableBufferPointer {
    SparkCloud.build(look.clouds, quality: quality, into: $0.baseAddress! + field)
  }
  try floats.withUnsafeBytes { try Data($0).write(to: URL(fileURLWithPath: file)) }
  let uniforms = BallUniforms(
    size: SIMD2(800, 600), time: 5, transition: 1, look: look,
    tints: look.tints([], fallback: SIMD3(0.25, 0.5, 1)), spin: 0.6, calm: false)
  let vectors = [
    uniforms.frame, uniforms.code, uniforms.shape, uniforms.spark, uniforms.glint, uniforms.look,
    uniforms.glow, uniforms.backdrop, uniforms.first, uniforms.second, uniforms.third,
  ]
  return (vectors + clouds.map(\.uniforms))
    .flatMap { vector in (0..<4).map { String(vector[$0]) } }.joined(separator: " ")
}

let given = CommandLine.arguments.dropFirst().map { $0 }
guard given.count == 6 else { fail() }
switch given[0] {
case "read":
  guard let width = Int(given[2]), let height = Int(given[3]), let rate = Double(given[4]),
    let spin = Double(given[5])
  else { fail() }
  print(read(given[1], width: width, height: height, rate: rate, spin: spin))
case "draw":
  guard let strength = Double(given[3]), let quality = Double(given[4]) else { fail() }
  print(
    try draw(
      given[1], look: BallLook.named(given[2]), strength: strength, quality: quality, id: given[5]))
default: fail()
}
