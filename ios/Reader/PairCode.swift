// port of src/code/frame.ts and src/code/layout.ts

import Foundation

enum PairCode {
  static let identifierBytes = 8
  static let parityBytes = 10
  static let codeBits = 160

  private static let exponents: [UInt8] = {
    var table = [UInt8](repeating: 0, count: 512)
    var value = 1
    for index in 0..<255 {
      table[index] = UInt8(value)
      value <<= 1
      if value & 0x100 != 0 { value ^= 0x11d }
    }
    for index in 255..<512 { table[index] = table[index - 255] }
    return table
  }()

  private static let logarithms: [Int] = {
    var table = [Int](repeating: 0, count: 256)
    for index in 0..<255 { table[Int(exponents[index])] = index }
    return table
  }()

  private static func multiply(_ a: UInt8, _ b: UInt8) -> UInt8 {
    a == 0 || b == 0 ? 0 : exponents[logarithms[Int(a)] + logarithms[Int(b)]]
  }

  private static let generator: [UInt8] = {
    var polynomial: [UInt8] = [1]
    for power in 0..<parityBytes {
      let factor: [UInt8] = [1, exponents[power]]
      var product = [UInt8](repeating: 0, count: polynomial.count + 1)
      for (j, right) in factor.enumerated() {
        for (i, left) in polynomial.enumerated() { product[i + j] ^= multiply(left, right) }
      }
      polynomial = product
    }
    return polynomial
  }()

  private static func checksum(_ bytes: [UInt8]) -> Int {
    var value = 0xffff
    for byte in bytes {
      value ^= Int(byte) << 8
      for _ in 0..<8 {
        value = value & 0x8000 != 0 ? ((value << 1) ^ 0x1021) & 0xffff : (value << 1) & 0xffff
      }
    }
    return value
  }

  static func encode(_ identifier: [UInt8]) -> [UInt8] {
    let check = checksum(identifier)
    let data = identifier + [UInt8(check >> 8), UInt8(check & 0xff)]
    var work = data + [UInt8](repeating: 0, count: parityBytes)
    for i in 0..<data.count {
      let coefficient = work[i]
      if coefficient == 0 { continue }
      for j in 1..<generator.count { work[i + j] ^= multiply(generator[j], coefficient) }
    }
    return data + work[data.count...]
  }

  static func signs(for identifier: [UInt8]) -> [Double] {
    let code = encode(identifier)
    return (0..<codeBits).map { (code[$0 >> 3] >> UInt8(7 - ($0 & 7))) & 1 == 1 ? 1 : -1 }
  }

  static func identifier(fromBase64URL text: String) -> [UInt8]? {
    let standard = text.replacingOccurrences(of: "-", with: "+")
      .replacingOccurrences(of: "_", with: "/")
    guard let data = Data(base64Encoded: standard + "="), data.count == identifierBytes else {
      return nil
    }
    return [UInt8](data)
  }

  static func base64URL(_ identifier: [UInt8]) -> String {
    Data(identifier).base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}

enum WaveLayout {
  struct Wave {
    let angular: Int
    let radial: Int
    let isSine: Bool
  }

  static let innerRadius = 0.36
  static let outerRadius = 0.94
  static let firstAngular = 2
  static let lastAngular = 10
  static let lastRadial = 9
  static let twist = 2.0
  static let pilotAngular = 2
  static let pilotRadial = 2
  static let pilotAmplitude = 2.0
  static let spin = 0.25

  static let waves: [Wave] = (firstAngular...lastAngular).flatMap { angular in
    (1...lastRadial).flatMap { radial -> [Wave] in
      angular == pilotAngular && radial == pilotRadial
        ? []
        : [
          Wave(angular: angular, radial: radial, isSine: false),
          Wave(angular: angular, radial: radial, isSine: true),
        ]
    }
  }
}
