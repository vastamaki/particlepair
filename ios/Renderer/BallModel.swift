// port of src/render/ball.ts, field.ts, params.ts and sparks.ts

import Foundation

struct BallUniforms {
  var frame = SIMD4<Float>()
  var code = SIMD4<Float>()
  var shape = SIMD4<Float>()
  var spark = SIMD4<Float>()
  var glint = SIMD4<Float>()
  var look = SIMD4<Float>()
  var glow = SIMD4<Float>()
  var backdrop = SIMD4<Float>()
  var first = SIMD4<Float>()
  var second = SIMD4<Float>()
  var third = SIMD4<Float>()

  init(
    size: SIMD2<Float>, time: Double, transition: Double, look: BallLook, tints: [BallLook.Tint],
    spin: Double, calm: Bool
  ) {
    let spin = spin * time
    let breath = calm ? 1 : 1 + 0.028 * sin(time * 2 * .pi / 7.5)
    var mean = SIMD3<Float>()
    for tint in tints { mean += tint.color * tint.share }
    mean /= max(mean.max(), 1e-4)
    frame = SIMD4(size.x, size.y, size.min() * 0.4, Float(time))
    code = SIMD4(Float(transition), Float(cos(spin)), Float(sin(spin)), Float(breath))
    shape = SIMD4(4.2, calm ? 0.3 : 1, calm ? 0.6 : 3, calm ? 0 : 0.1)
    spark = SIMD4(
      Float(look.lit), Float(1 / look.life), Float(look.glitter * (calm ? 0.3 : 1)),
      Float(look.flash * (calm ? 0.4 : 1)))
    glint = SIMD4(
      Float(1 - look.glintSparks), Float(look.glintLight / look.glintSparks),
      Float((1 - look.glintLight) / (1 - look.glintSparks)), 0)
    self.look = SIMD4(Float(look.exposure), Float(look.bloom), 0.4, 0.003)
    glow = SIMD4(mean, 0.2)
    backdrop = SIMD4(0.0006, 0.0007, 0.0012, 1)
    let rest = tints.dropFirst()
    let next = rest.first ?? tints[0]
    first = SIMD4(tints[0].color, tints[0].share)
    second = SIMD4(next.color, tints[0].share + next.share)
    third = SIMD4((rest.dropFirst().first ?? next).color, 1)
  }
}

enum BallLight {
  static let table: [Float] = {
    let size = 96
    var bins = [Double](repeating: 0, count: size)
    for i in 0..<160 {
      for j in 0..<50 {
        let radius = cbrt((Double(i) + 0.5) / 160) * (0.4 + 0.58 * ((Double(j) + 0.5) / 50))
        for k in 0..<160 {
          let height = (Double(k) + 0.5) / 160 * 2 - 1
          let near = 0.62 + 0.38 * radius * height
          let bin = min(size - 1, Int(radius * (1 - height * height).squareRoot() * Double(size)))
          bins[bin] += near * (0.75 + 0.5 * near) * (0.75 + 0.5 * near)
        }
      }
    }
    var light = bins.enumerated().map { $1 / (Double($0) + 0.5) }
    let middle = (light[5] + light[6] + light[7]) / 3
    for index in 0..<5 { light[index] = middle }
    for _ in 0..<2 {
      let before = light
      for index in 0..<size {
        light[index] = 0.25 * before[max(0, index - 1)] + 0.5 * before[index]
          + 0.25 * before[min(size - 1, index + 1)]
      }
    }
    let top = light.max()!
    return light.map { Float($0 / top) }
  }()

  static func value(at radius: Double) -> Double {
    if radius >= 1 { return 0 }
    let x = radius * 96 - 0.5
    let index = max(0, min(94, Int(x.rounded(.down))))
    let fraction = max(0, min(1, x - Double(index)))
    return Double(table[index]) * (1 - fraction) + Double(table[index + 1]) * fraction
  }
}

enum CodeField {
  static let size = 256
  private static let codeRadius = 0.66

  static func bake(_ identifier: [UInt8]?, depth: Double) -> [Float] {
    let signs = identifier.map(PairCode.signs)
    let waves = WaveLayout.waves
    let pilot = WaveLayout.pilotAmplitude
    let scale = 1 / ((Double(PairCode.codeBits) + pilot * pilot) / 4).squareRoot()
    let level = 0.55 * BallLight.value(at: 0.5 * codeRadius)
    let halo = 0.4 * 0.44 * level / BallLight.value(at: codeRadius)
    var output = [Float](repeating: 0, count: size * size)
    var cosines = [Double](repeating: 0, count: WaveLayout.lastAngular + 1)
    var sines = cosines
    var radials = [Double](repeating: 0, count: WaveLayout.lastRadial + 1)
    for y in 0..<size {
      for x in 0..<size {
        var u = (Double(x) + 0.5) / Double(size) * 2
        var v = (Double(y) + 0.5) / Double(size) * 2
        if u > 1 { u -= 2 }
        if v > 1 { v -= 2 }
        let radius = hypot(u, v) / codeRadius
        let inside = 1 - smooth((radius - 0.83) / 0.34)
        guard inside > 0 else {
          output[y * size + x] = Float(halo)
          continue
        }
        var wave = 0.0
        if let signs, radius < 0.95 {
          let across = min(
            1, (radius - WaveLayout.innerRadius) / (WaveLayout.outerRadius - WaveLayout.innerRadius))
          let angle = atan2(v, u) - WaveLayout.twist * across
          for m in 1...WaveLayout.lastAngular {
            cosines[m] = cos(Double(m) * angle)
            sines[m] = sin(Double(m) * angle)
          }
          for n in 1...WaveLayout.lastRadial { radials[n] = cos(Double(n) * .pi * across) }
          wave = pilot * cosines[WaveLayout.pilotAngular] * radials[WaveLayout.pilotRadial]
          for (sign, item) in zip(signs, waves) {
            wave += sign * (item.isSine ? sines[item.angular] : cosines[item.angular])
              * radials[item.radial]
          }
          wave *= scale
        }
        let shown = min(1, radius / 0.1)
        let edge = min(radius, 1.2)
        let light = (0.74 - 0.3 * edge * edge) * max(0, 1 + depth * shown * wave)
        let disc = light * level / max(0.02, BallLight.value(at: min(0.97, radius * codeRadius)))
        output[y * size + x] = Float(halo + (disc - halo) * inside)
      }
    }
    return output
  }

  static func smooth(_ x: Double) -> Double {
    x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x)
  }
}

struct SparkCloud {
  static let shells = 48
  static let floatsPerSpark = 8

  let first: Int
  let count: Int
  let uniforms: SIMD4<Float>

  static func count(_ cloud: BallLook.Cloud, quality: Double) -> Int {
    max(1000, Int((Double(cloud.count) * quality).rounded()))
  }

  // sparks needs room for the count of every cloud
  static func build(
    _ shapes: [BallLook.Cloud], quality: Double, into sparks: UnsafeMutablePointer<Float>
  ) -> [SparkCloud] {
    var state: UInt32 = 11
    func random() -> Double {
      state &+= 0x6d2b_79f5
      var value = (state ^ (state >> 15)) &* (1 | state)
      value = (value &+ (value ^ (value >> 7)) &* (61 | value)) ^ value
      return Double(value ^ (value >> 14)) / 4_294_967_296
    }
    let totalLight = 30000.0 * 4 / 2.45
    var at = 0
    return shapes.map { shape in
      let first = at
      let total = count(shape, quality: quality)
      var members = [[(Double, Double)]](repeating: [], count: shells)
      for _ in 0..<total {
        let weight = random()
        let spread = random()
        let radius = cbrt(weight) * (0.4 + 0.58 * spread)
        members[min(shells - 1, Int(radius * Double(shells)))].append((weight, spread))
      }
      for shell in members {
        let count = shell.count
        let rows = max(1, Int((Double(count) / 2).squareRoot().rounded()))
        var placed = 0
        for row in 0..<rows {
          let through = (Double((row + 1) * count) / Double(rows)).rounded()
          let inRow = Int(through - (Double(row * count) / Double(rows)).rounded())
          let offset = random()
          for index in 0..<inRow {
            let spark = sparks + at * floatsPerSpark
            spark[0] = Float(min(0.999999, (Double(row) + random()) / Double(rows)))
            spark[1] = Float(
              ((Double(index) + random()) / Double(inRow) + offset)
                .truncatingRemainder(dividingBy: 1))
            spark[2] = Float(random())
            spark[3] = Float(shell[placed].0)
            spark[4] = Float(shell[placed].1)
            spark[5] = Float(random())
            spark[6] = Float(random())
            spark[7] = Float(random())
            placed += 1
            at += 1
          }
        }
      }
      let light = shape.share * totalLight / (Double(total) * shape.size * shape.size)
      return SparkCloud(
        first: first, count: total,
        uniforms: SIMD4(Float(shape.size), Float(light), Float(shells), 0))
    }
  }
}
