// reads 8-bit gray frames from a file with the iOS reader, for src/native/parity.test.ts
import Foundation

let arguments = CommandLine.arguments
guard arguments.count == 5, let recording = FileManager.default.contents(atPath: arguments[1]),
  let width = Int(arguments[2]), let height = Int(arguments[3]), let rate = Double(arguments[4])
else {
  print("usage: parity <file> <width> <height> <frames a second>")
  exit(1)
}

let reader = PairReader()
let size = width * height
var answer = "none"
for frame in 0..<(recording.count / size) {
  let pixels = Storage<UInt8>(repeating: 0, count: size)
  recording.copyBytes(to: pixels.base, from: frame * size..<(frame + 1) * size)
  let image = GrayImage(width: width, height: height, pixels: pixels)
  if case .found(let identifier) = reader.read(image, time: Double(frame) / rate) {
    answer = "\(PairCode.base64URL(identifier)) \(frame + 1)"
    break
  }
}
print(answer)
