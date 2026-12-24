// port of src/read/waves.ts

import Foundation

final class RingSpectrum {
  static let orders = WaveLayout.lastAngular + 1

  let count: Int
  let cosine: Storage<Double>
  let sine: Storage<Double>

  init(count: Int) {
    self.count = count
    cosine = Storage(repeating: 0, count: count * Self.orders)
    sine = Storage(repeating: 0, count: count * Self.orders)
  }

  func analyze(_ grid: Storage<Float>, samples: Int, table: TrigonometricTable) {
    for ring in 0..<count {
      let row = grid.base + ring * samples
      var mean = 0.0
      for index in 0..<samples { mean += Double(row[index]) }
      mean /= Double(samples)
      let scale = mean > 1e-6 ? 2 / (mean * Double(samples)) : 0
      for order in WaveLayout.firstAngular...WaveLayout.lastAngular {
        let cosines = table.cosine.base + order * samples
        let sines = table.sine.base + order * samples
        var c = 0.0
        var s = 0.0
        for index in 0..<samples {
          let value = Double(row[index])
          c += value * cosines[index]
          s += value * sines[index]
        }
        cosine[ring * Self.orders + order] = c * scale
        sine[ring * Self.orders + order] = s * scale
      }
    }
  }
}

final class TrigonometricTable {
  let cosine: Storage<Double>
  let sine: Storage<Double>

  init(rows: Int, columns: Int, angle: (Int, Int) -> Double) {
    cosine = Storage(repeating: 0, count: rows * columns)
    sine = Storage(repeating: 0, count: rows * columns)
    for row in 0..<rows {
      for column in 0..<columns {
        let value = angle(row, column)
        cosine[row * columns + column] = cos(value)
        sine[row * columns + column] = sin(value)
      }
    }
  }
}

enum Handedness {
  case forward
  case mirrored
  case unknown
}

struct WaveSpectrum {
  let cosine: Storage<Double>
  let sine: Storage<Double>
  let energy: Double
}

struct WaveMatch {
  let spectrum: WaveSpectrum
  let mirrored: Bool
  let turns: [Double]
}

final class WaveReader {
  static let bands = 40
  static let fineRings = 56
  static let fineInner = 0.26
  static let fineOuter = 1.16

  private static let columns = WaveLayout.lastRadial + 1
  private static let turnStep = 0.008
  private static let turnSteps = Int((Double.pi / turnStep).rounded(.up))
  private static let coarseTurns = 4
  private static let turnCandidates = 4
  private static let strengthLimit = 1.7

  private let twists: TrigonometricTable
  private let turns: TrigonometricTable
  private let radial: Storage<Double>
  private let strengths = Storage<Double>(repeating: 0, count: PairCode.codeBits / 2)

  init() {
    let bands = Self.bands
    twists = TrigonometricTable(rows: bands, columns: RingSpectrum.orders) { band, order in
      Double(order) * WaveLayout.twist * ((Double(band) + 0.5) / Double(bands))
    }
    turns = TrigonometricTable(rows: Self.turnSteps, columns: RingSpectrum.orders) { step, order in
      Double(order * step) * Self.turnStep
    }
    radial = Storage(repeating: 0, count: bands * Self.columns)
    for band in 0..<bands {
      let position = (Double(band) + 0.5) / Double(bands)
      for order in 1...WaveLayout.lastRadial {
        radial[band * Self.columns + order] =
          2 * cos(Double(order) * .pi * position) / Double(bands)
      }
    }
  }

  @inline(__always)
  private static func index(_ angular: Int, _ radial: Int) -> Int { angular * columns + radial }

  @inline(__always)
  private static func isPilot(_ angular: Int, _ radial: Int) -> Bool {
    angular == WaveLayout.pilotAngular && radial == WaveLayout.pilotRadial
  }

  private static func ringPosition(size: Double, band: Int) -> Double {
    let span = WaveLayout.outerRadius - WaveLayout.innerRadius
    let radius = size * (WaveLayout.innerRadius + span * (Double(band) + 0.5) / Double(bands))
    return (radius - fineInner) / (fineOuter - fineInner) * Double(fineRings) - 0.5
  }

  private func limitStrongWaves(_ c: Storage<Double>, _ s: Storage<Double>) {
    var count = 0
    for m in WaveLayout.firstAngular...WaveLayout.lastAngular {
      for n in 1...WaveLayout.lastRadial where !Self.isPilot(m, n) {
        let at = Self.index(m, n)
        strengths[count] = (c[at] * c[at] + s[at] * s[at]).squareRoot()
        count += 1
      }
    }
    var ordered = UnsafeMutableBufferPointer(start: strengths.base, count: count)
    ordered.sort()
    let limit = Self.strengthLimit * strengths[count >> 1]
    for m in WaveLayout.firstAngular...WaveLayout.lastAngular {
      for n in 1...WaveLayout.lastRadial {
        let at = Self.index(m, n)
        let strength = (c[at] * c[at] + s[at] * s[at]).squareRoot()
        guard strength > limit else { continue }
        let ratio = limit / strength
        c[at] *= ratio * ratio * ratio
        s[at] *= ratio * ratio * ratio
      }
    }
  }

  private func spectrum(_ rings: RingSpectrum, size: Double, mirrored: Bool) -> WaveSpectrum {
    let orders = RingSpectrum.orders
    let c = Storage<Double>(repeating: 0, count: orders * Self.columns)
    let s = Storage<Double>(repeating: 0, count: orders * Self.columns)
    for band in 0..<Self.bands {
      let position = max(
        0, min(Double(rings.count) - 1.0001, Self.ringPosition(size: size, band: band)))
      let lower = Int(position) * orders
      let fraction = position - Double(Int(position))
      for m in WaveLayout.firstAngular...WaveLayout.lastAngular {
        let a = rings.cosine[lower + m] * (1 - fraction)
          + rings.cosine[lower + orders + m] * fraction
        let b = rings.sine[lower + m] * (1 - fraction) + rings.sine[lower + orders + m] * fraction
        let twistCosine = twists.cosine[band * orders + m]
        let twistSine = mirrored ? -twists.sine[band * orders + m] : twists.sine[band * orders + m]
        let cc = a * twistCosine + b * twistSine
        let ss = b * twistCosine - a * twistSine
        for n in 1...WaveLayout.lastRadial {
          let weight = radial[band * Self.columns + n]
          c[Self.index(m, n)] += cc * weight
          s[Self.index(m, n)] += ss * weight
        }
      }
    }
    limitStrongWaves(c, s)
    var energy = 0.0
    for m in WaveLayout.firstAngular...WaveLayout.lastAngular {
      for n in 1...WaveLayout.lastRadial where !Self.isPilot(m, n) {
        let at = Self.index(m, n)
        energy += c[at] * c[at] + s[at] * s[at]
      }
    }
    return WaveSpectrum(cosine: c, sine: s, energy: energy)
  }

  private func alignment(_ spectrum: WaveSpectrum, step: Int) -> Double {
    let row = step * RingSpectrum.orders
    let c = spectrum.cosine.base
    let s = spectrum.sine.base
    var sum = 0.0
    for m in WaveLayout.firstAngular...WaveLayout.lastAngular {
      let turnCosine = turns.cosine[row + m]
      let turnSine = turns.sine[row + m]
      for n in 1...WaveLayout.lastRadial where !Self.isPilot(m, n) {
        let at = Self.index(m, n)
        sum += abs(c[at] * turnCosine + s[at] * turnSine) + abs(s[at] * turnCosine - c[at] * turnSine)
      }
    }
    return sum
  }

  func evenness(_ rings: RingSpectrum, size: Double, handedness: Handedness) -> Double {
    let options: [Bool] =
      switch handedness {
      case .forward: [false]
      case .mirrored: [true]
      case .unknown: [false, true]
      }
    var best = 0.0
    for mirrored in options {
      let waves = spectrum(rings, size: size, mirrored: mirrored)
      guard waves.energy > 0 else { continue }
      var strongest = 0.0
      for step in stride(from: 0, through: Self.turnSteps / 2, by: Self.coarseTurns) {
        strongest = max(strongest, alignment(waves, step: step))
      }
      best = max(best, strongest / (Double(PairCode.codeBits) * waves.energy).squareRoot())
    }
    return best
  }

  func match(_ rings: RingSpectrum, size: Double, handedness: Handedness) -> WaveMatch {
    let plain = handedness == .mirrored ? nil : spectrum(rings, size: size, mirrored: false)
    let flipped = handedness == .forward ? nil : spectrum(rings, size: size, mirrored: true)
    let mirrored = plain.map { (flipped?.energy ?? -1) > $0.energy } ?? true
    let waves = (mirrored ? flipped : plain)!
    let pilot = Self.index(WaveLayout.pilotAngular, WaveLayout.pilotRadial)
    let steps = Self.turnSteps
    let fit = (0..<steps).map { step -> Double in
      let at = step * RingSpectrum.orders + WaveLayout.pilotAngular
      return alignment(waves, step: step) + WaveLayout.pilotAmplitude
        * (waves.cosine[pilot] * turns.cosine[at] + waves.sine[pilot] * turns.sine[at])
    }
    let peaks = (0..<steps).filter {
      fit[$0] >= fit[($0 + steps - 1) % steps] && fit[$0] > fit[($0 + 1) % steps]
    }.sorted { fit[$0] > fit[$1] }
    return WaveMatch(
      spectrum: waves, mirrored: mirrored,
      turns: peaks.prefix(Self.turnCandidates).map { Double($0) * Self.turnStep })
  }

  func softBits(_ match: WaveMatch, near rough: Double) -> [Double]? {
    let c = match.spectrum.cosine
    let s = match.spectrum.sine
    let pilot = Self.index(WaveLayout.pilotAngular, WaveLayout.pilotRadial)
    guard c[pilot] != 0 || s[pilot] != 0 else { return nil }
    let waves = WaveLayout.waves
    var power = 0.0
    for wave in waves where !wave.isSine {
      let at = Self.index(wave.angular, wave.radial)
      power += c[at] * c[at] + s[at] * s[at]
    }
    let root = (power / Double(waves.count)).squareRoot()
    let unit = root > 0 ? root : 1
    func bits(at turn: Double) -> [Double] {
      let cosines = (0...WaveLayout.lastAngular).map { cos(Double($0) * turn) }
      let sines = (0...WaveLayout.lastAngular).map { sin(Double($0) * turn) }
      return waves.map { wave in
        let at = Self.index(wave.angular, wave.radial)
        let turnCosine = cosines[wave.angular]
        let turnSine = sines[wave.angular]
        let value =
          wave.isSine
          ? s[at] * turnCosine - c[at] * turnSine
          : c[at] * turnCosine + s[at] * turnSine
        return (match.mirrored && wave.isSine ? -value : value) / unit
      }
    }
    func sharpness(_ turn: Double) -> Double { bits(at: turn).reduce(0) { $0 + abs($1) } }
    var turn = rough
    var best = sharpness(rough)
    var step = 0.005
    while step > 0.0005 {
      for candidate in [turn - step, turn + step] {
        let value = sharpness(candidate)
        if value > best {
          best = value
          turn = candidate
        }
      }
      step /= 2
    }
    return bits(at: turn)
  }

  static func halfTurn(_ bits: [Double]) -> [Double] {
    zip(WaveLayout.waves, bits).map { $0.angular % 2 == 1 ? -$1 : $1 }
  }
}
