// port of src/read/sum.ts

import Foundation

struct Slant: Equatable {
  var x = 0.0
  var y = 0.0
}

struct SizeFit {
  let slant: Slant
  let evenness: Double
  let size: Double
  let alternatives: [Double]
}

enum FlatPicture {
  static let side = 160
  static let span = 1.25
  static let level = 100.0
  static let middle = Double(side) / 2 - 0.5
  static let cellsPerRadius = Double(side) / 2 / span

  static func empty() -> Storage<Float> { Storage(repeating: 0, count: side * side) }

  @inline(__always)
  static func sample(_ picture: UnsafeMutablePointer<Float>, _ x: Double, _ y: Double) -> Double {
    guard x >= 0, y >= 0 else { return 0 }
    let column = Int(x)
    let row = Int(y)
    if column + 1 >= side || row + 1 >= side { return 0 }
    let ax = x - Double(column)
    let ay = y - Double(row)
    let at = row * side + column
    return Double(picture[at]) * (1 - ax) * (1 - ay)
      + Double(picture[at + 1]) * ax * (1 - ay)
      + Double(picture[at + side]) * (1 - ax) * ay
      + Double(picture[at + side + 1]) * ax * ay
  }
}

final class BallFlattener {
  private let coverage = FlatPicture.empty()

  func flatten(_ image: GrayImage, _ ball: Ball, into output: Storage<Float>) -> Bool {
    let determinant = ball.a * ball.d - ball.b * ball.b
    guard determinant > 0 else { return false }
    let ia = ball.d / determinant
    let ib = -ball.b / determinant
    let id = ball.a / determinant
    let side = FlatPicture.side
    let cells = FlatPicture.cellsPerRadius
    let middle = FlatPicture.middle
    let reachX = FlatPicture.span * 1.45 * hypot(ball.a, ball.b)
    let reachY = FlatPicture.span * 1.45 * hypot(ball.b, ball.d)
    let minX = max(0, Int((ball.x - reachX).rounded(.down)))
    let maxX = min(image.width - 1, Int((ball.x + reachX).rounded(.up)))
    let minY = max(0, Int((ball.y - reachY).rounded(.down)))
    let maxY = min(image.height - 1, Int((ball.y + reachY).rounded(.up)))
    guard minX <= maxX, minY <= maxY else { return false }
    output.fill(0)
    coverage.fill(0)
    let light = output.base
    let cover = coverage.base
    let pixels = image.pixels.base
    let sky = ball.sky - 0.01
    for y in minY...maxY {
      let dy = Double(y) + 0.5 - ball.y
      for x in minX...maxX {
        let dx = Double(x) + 0.5 - ball.x
        let px = middle + (ia * dx + ib * dy) * cells
        let py = middle + (ib * dx + id * dy) * cells
        guard px >= 0, py >= 0 else { continue }
        let column = Int(px)
        let row = Int(py)
        if column + 1 >= side || row + 1 >= side { continue }
        let ax = px - Double(column)
        let ay = py - Double(row)
        let value = Double(pixels[y * image.width + x]) - sky
        let at = row * side + column
        let w00 = (1 - ax) * (1 - ay)
        let w10 = ax * (1 - ay)
        let w01 = (1 - ax) * ay
        let w11 = ax * ay
        light[at] += Float(value * w00)
        light[at + 1] += Float(value * w10)
        light[at + side] += Float(value * w01)
        light[at + side + 1] += Float(value * w11)
        cover[at] += Float(w00)
        cover[at + 1] += Float(w10)
        cover[at + side] += Float(w01)
        cover[at + side + 1] += Float(w11)
      }
    }
    var sum = 0.0
    var count = 0
    for row in 0..<side {
      let qy = (Double(row) - middle) / cells
      for column in 0..<side {
        let at = row * side + column
        let value = cover[at] > 0.2 ? light[at] / cover[at] : 0
        light[at] = value
        let qx = (Double(column) - middle) / cells
        if qx * qx + qy * qy < 0.81 {
          sum += Double(value)
          count += 1
        }
      }
    }
    guard sum > 0 else { return false }
    let scale = Float(FlatPicture.level * Double(count) / sum)
    for at in 0..<output.count { light[at] *= scale }
    return true
  }
}

struct BallRim {
  let radius: Double
  let x: Double
  let y: Double

  private static let sectors = 24
  private static let steps = 60
  private static let reach = 1.3

  init?(of flat: Storage<Float>) {
    let sectors = Self.sectors
    let steps = Self.steps
    let reach = Self.reach
    var profile = [Double](repeating: 0, count: sectors * steps)
    var counted = [Double](repeating: 0, count: sectors * steps)
    let side = FlatPicture.side
    for y in 0..<side {
      for x in 0..<side {
        let value = Double(flat[y * side + x])
        if value == 0 { continue }
        let dx = Double(x) - FlatPicture.middle
        let dy = Double(y) - FlatPicture.middle
        let distance = (dx * dx + dy * dy).squareRoot() / FlatPicture.cellsPerRadius
        let step = Int(distance / reach * Double(steps))
        if step >= steps { continue }
        let sector = Int((atan2(dy, dx) / (2 * .pi) + 1) * Double(sectors)) % sectors
        profile[sector * steps + step] += value
        counted[sector * steps + step] += 1
      }
    }
    var rims: [(radius: Double, angle: Double)] = []
    let innerFrom = Int(0.3 / reach * Double(steps))
    let innerTo = 0.6 / reach * Double(steps)
    for sector in 0..<sectors {
      func light(_ step: Int) -> Double? {
        var sum = 0.0
        var count = 0.0
        for at in max(0, step - 2)...min(steps - 1, step + 2) {
          sum += profile[sector * steps + at]
          count += counted[sector * steps + at]
        }
        return count > 8 ? sum / count : nil
      }
      var inner = 0.0
      var innerCount = 0.0
      var step = innerFrom
      while Double(step) < innerTo {
        if let value = light(step) {
          inner += value
          innerCount += 1
        }
        step += 1
      }
      if innerCount == 0 { continue }
      let level = 0.5 * inner / innerCount
      step = steps - 2
      while Double(step) >= innerTo {
        guard let here = light(step), let next = light(step + 1) else { break }
        if here >= level && next < level {
          let edge = Double(step) + 0.5 + (here - level) / (here - next)
          rims.append((edge / Double(steps) * reach, (Double(sector) + 0.5) / Double(sectors) * 2 * .pi))
          break
        }
        if next >= level { break }
        step -= 1
      }
    }
    if rims.count < sectors - 3 { return nil }
    let median = rims.map(\.radius).sorted()[rims.count >> 1]
    var matrix = [[Double]](repeating: [0, 0, 0], count: 3)
    var vector = [0.0, 0, 0]
    var used = 0
    for rim in rims where abs(rim.radius - median) <= 0.08 {
      let row = [1, cos(rim.angle), sin(rim.angle)]
      for i in 0..<3 {
        vector[i] += row[i] * rim.radius
        for j in 0..<3 { matrix[i][j] += row[i] * row[j] }
      }
      used += 1
    }
    if used < sectors - 6 { return nil }
    for i in 0..<3 {
      let pivot = matrix[i][i]
      guard abs(pivot) > 1e-9 else { return nil }
      for j in 0..<3 { matrix[i][j] /= pivot }
      vector[i] /= pivot
      for k in 0..<3 where k != i {
        let factor = matrix[k][i]
        for j in 0..<3 { matrix[k][j] -= factor * matrix[i][j] }
        vector[k] -= factor * vector[i]
      }
    }
    radius = vector[0]
    x = vector[1]
    y = vector[2]
  }
}

final class FrameSum {
  private static let rings = 40
  private static let ringInner = 0.32
  private static let ringOuter = 1.06
  private static let samples = 192
  private static let orders = WaveLayout.lastAngular - WaveLayout.firstAngular + 1
  private static let fineSamples = 96
  private static let smallestSize = 0.76
  private static let sizeStep = 0.02
  private static let sizeSteps = 16
  private static let sure = 0.22
  private static let unsure = 0.1
  private static let elsewhere = 0.3
  private static let nearby = 0.048

  private static let ringPoints: (x: Storage<Double>, y: Storage<Double>) = {
    let x = Storage<Double>(repeating: 0, count: rings * samples)
    let y = Storage<Double>(repeating: 0, count: rings * samples)
    for ring in 0..<rings {
      let radius = ringInner + (ringOuter - ringInner) * (Double(ring) + 0.5) / Double(rings)
      for sample in 0..<samples {
        let angle = Double(sample) / Double(samples) * 2 * .pi
        x[ring * samples + sample] =
          radius * cos(angle) * FlatPicture.cellsPerRadius + FlatPicture.middle
        y[ring * samples + sample] =
          radius * sin(angle) * FlatPicture.cellsPerRadius + FlatPicture.middle
      }
    }
    return (x, y)
  }()

  private static let ringWaves = TrigonometricTable(rows: orders, columns: samples) {
    Double(($0 + WaveLayout.firstAngular) * $1) * 2 * .pi / Double(samples)
  }

  private static let fineWaves = TrigonometricTable(
    rows: RingSpectrum.orders, columns: fineSamples
  ) { Double($0 * $1) * 2 * .pi / Double(fineSamples) }

  private static let finePoints = TrigonometricTable(rows: fineSamples, columns: 2) {
    (Double($0) + ($1 == 0 ? -0.25 : 0.25)) / Double(fineSamples) * 2 * .pi
  }

  private struct Spectrum {
    let re = Storage<Double>(repeating: 0, count: rings * orders)
    let im = Storage<Double>(repeating: 0, count: rings * orders)

    func copy() -> (re: Storage<Double>, im: Storage<Double>) { (re.copy(), im.copy()) }
  }

  private(set) var weight = 0.0
  private(set) var astray = 0
  private(set) var locked = false
  private let picture = FlatPicture.empty()
  private let frame = FlatPicture.empty()
  private let current = Spectrum()
  private let reference = Spectrum()
  private var recent: [(re: Storage<Double>, im: Storage<Double>)] = []
  private var turn = 0.0
  private var meanTurn = 0.0
  private var slant = Slant()
  private var lastTime: Double?
  private let grid = Storage<Float>(
    repeating: 0, count: WaveReader.fineRings * FrameSum.fineSamples)
  private let rings = RingSpectrum(count: WaveReader.fineRings)
  private let memory: Double
  private let spin: Double
  private let lag: Int
  private let waves: WaveReader

  init(memory: Double, spin: Double = 0, lag: Int = 0, waves: WaveReader) {
    self.memory = memory
    self.spin = spin
    self.lag = lag
    self.waves = waves
  }

  private var handedness: Handedness { spin > 0 ? .forward : spin < 0 ? .mirrored : .unknown }

  func clear(slant: Slant) {
    self.slant = slant
    picture.fill(0)
    weight = 0
    astray = 0
    locked = false
    recent.removeAll()
    reference.re.fill(0)
    reference.im.fill(0)
    lastTime = nil
    meanTurn = 0
  }

  private func turnFrame(_ flat: Storage<Float>) {
    let c = cos(turn)
    let s = sin(turn)
    let side = FlatPicture.side
    let middle = FlatPicture.middle
    let cells = FlatPicture.cellsPerRadius
    let square = slant.x * slant.x + slant.y * slant.y
    let squeeze = (1 - square).squareRoot()
    let bend = square > 0 ? (1 - squeeze) / square : 0
    for row in 0..<side {
      let y = Double(row) - middle
      for column in 0..<side {
        let x = Double(column) - middle
        let ux = c * x - s * y
        let uy = s * x + c * y
        let along = ux * slant.x + uy * slant.y
        let w = 1 + along / cells
        frame.base[row * side + column] = Float(
          FlatPicture.sample(
            flat.base,
            middle + (slant.x * cells + squeeze * ux + bend * along * slant.x) / w,
            middle + (slant.y * cells + squeeze * uy + bend * along * slant.y) / w))
      }
    }
  }

  private func analyzeFrame() {
    let samples = Self.samples
    let points = Self.ringPoints
    let table = Self.ringWaves
    var values = [Double](repeating: 0, count: samples)
    for ring in 0..<Self.rings {
      var mean = 0.0
      for sample in 0..<samples {
        let at = ring * samples + sample
        values[sample] = FlatPicture.sample(frame.base, points.x[at], points.y[at])
        mean += values[sample]
      }
      mean /= Double(samples)
      let scale = 1 / max(mean, 0.05 * FlatPicture.level) / Double(samples)
      for order in 0..<Self.orders {
        var c = 0.0
        var s = 0.0
        for sample in 0..<samples {
          c += values[sample] * table.cosine[order * samples + sample]
          s += values[sample] * table.sine[order * samples + sample]
        }
        current.re[ring * Self.orders + order] = c * scale
        current.im[ring * Self.orders + order] = s * scale
      }
    }
  }

  private func correction() -> Double {
    let orders = Self.orders
    let total = Self.rings * orders
    var kept = 0.0
    var own = 0.0
    var cr = [Double](repeating: 0, count: orders)
    var ci = [Double](repeating: 0, count: orders)
    for at in 0..<total {
      let re = reference.re[at]
      let im = reference.im[at]
      let fr = current.re[at]
      let fi = current.im[at]
      kept += re * re + im * im
      own += fr * fr + fi * fi
      cr[at % orders] += fr * re + fi * im
      ci[at % orders] += fi * re - fr * im
    }
    guard kept > 0 else { return 0 }
    func agreement(_ angle: Double) -> Double {
      var sum = 0.0
      for order in 0..<orders {
        let turned = Double(order + WaveLayout.firstAngular) * angle
        sum += cr[order] * cos(turned) - ci[order] * sin(turned)
      }
      return sum
    }
    let root = (own * kept).squareRoot()
    let grain = root > 0 ? root : 1
    var best = -Double.infinity
    var bestAngle = 0.0
    var angle = -Self.nearby
    while angle <= Self.nearby + 1e-9 {
      let value = agreement(angle)
      if value > best {
        best = value
        bestAngle = angle
      }
      angle += 0.004
    }
    let score = best / grain
    if score >= Self.sure {
      locked = true
      astray = 0
    } else if score < Self.unsure {
      astray += 1
    }
    if score > Self.unsure {
      let left = agreement(bestAngle - 0.004)
      let right = agreement(bestAngle + 0.004)
      let bend = left - 2 * best + right
      let top = bestAngle + (bend < 0 ? 0.002 * (left - right) / bend : 0)
      return top * min(1, (score - Self.unsure) / (Self.sure - Self.unsure))
    }
    guard astray > 6 else { return 0 }
    var far = 0.0
    var farAngle = 0.0
    for step in 0..<180 {
      let candidate = Double(step) / 180 * 2 * .pi - .pi
      let value = agreement(candidate)
      if value > far {
        far = value
        farAngle = candidate
      }
    }
    guard far / grain >= Self.elsewhere else { return 0 }
    astray = 0
    return farAngle
  }

  func add(_ flat: Storage<Float>, time: Double, worth: Double) {
    if let lastTime {
      let elapsed = time - lastTime
      if elapsed > 0 && elapsed < 0.5 { turn += spin * elapsed }
    }
    lastTime = time
    turnFrame(flat)
    if spin == 0 {
      analyzeFrame()
      let by = correction()
      if by != 0 { turn -= by }
      if abs(by) > 0.012 {
        turnFrame(flat)
        analyzeFrame()
      } else if by != 0 {
        for order in 0..<Self.orders {
          let c = cos(Double(order + WaveLayout.firstAngular) * by)
          let s = sin(Double(order + WaveLayout.firstAngular) * by)
          for ring in 0..<Self.rings {
            let at = ring * Self.orders + order
            let re = current.re[at]
            let im = current.im[at]
            current.re[at] = re * c - im * s
            current.im[at] = re * s + im * c
          }
        }
      }
    }
    let keep = Float(memory)
    let share = Float(worth)
    for at in 0..<picture.count {
      picture.base[at] = picture.base[at] * keep + share * frame.base[at]
    }
    weight = weight * memory + worth
    meanTurn += worth / weight * (turn - meanTurn)
    if spin != 0 { return }
    recent.append(current.copy())
    let due = recent.count > lag ? recent.removeFirst() : nil
    let faded = pow(memory, Double(lag))
    for at in 0..<reference.re.count {
      reference.re[at] = reference.re[at] * memory + (due.map { $0.re[at] * faded } ?? 0)
      reference.im[at] = reference.im[at] * memory + (due.map { $0.im[at] * faded } ?? 0)
    }
  }

  private func analyze(at target: Slant) {
    let c = cos(meanTurn)
    let s = sin(meanTurn)
    let dx = target.x - slant.x
    let dy = target.y - slant.y
    let ex = c * dx + s * dy
    let ey = c * dy - s * dx
    let square = ex * ex + ey * ey
    let squeeze = max(0, 1 - square).squareRoot()
    let cells = FlatPicture.cellsPerRadius
    let middle = FlatPicture.middle
    let samples = Self.fineSamples
    let points = Self.finePoints
    let span = WaveReader.fineOuter - WaveReader.fineInner
    for ring in 0..<WaveReader.fineRings {
      let radius =
        WaveReader.fineInner + span * (Double(ring) + 0.5) / Double(WaveReader.fineRings)
      for sample in 0..<samples {
        var sum = 0.0
        for half in 0..<2 {
          let ux = radius * points.cosine[sample * 2 + half]
          let uy = radius * points.sine[sample * 2 + half]
          let along = square > 0 ? (ux * ex + uy * ey) / square : 0
          let px = ux - along * ex
          let py = uy - along * ey
          let w = 1 + ux * ex + uy * ey
          sum += FlatPicture.sample(
            picture.base,
            middle + (ex + along * ex + squeeze * px) / w * cells,
            middle + (ey + along * ey + squeeze * py) / w * cells)
        }
        grid[ring * samples + sample] = Float(sum)
      }
    }
    rings.analyze(grid, samples: samples, table: Self.fineWaves)
  }

  func fit(at target: Slant) -> SizeFit? {
    guard weight > 0 else { return nil }
    analyze(at: target)
    func size(_ step: Double) -> Double { Self.smallestSize + step * Self.sizeStep }
    let fits = (0...Self.sizeSteps).map {
      waves.evenness(rings, size: size(Double($0)), handedness: handedness)
    }
    let best = fits.max()!
    let top = fits.firstIndex(of: best)!
    let alternatives = fits.indices.filter {
      abs($0 - top) > 1
        && ($0 == 0 || fits[$0] >= fits[$0 - 1])
        && ($0 == fits.count - 1 || fits[$0] >= fits[$0 + 1])
    }.sorted { fits[$0] > fits[$1] }.prefix(2).map { size(Double($0)) }
    var shift = 0.0
    if top > 0 && top < fits.count - 1 {
      let bend = fits[top - 1] - 2 * best + fits[top + 1]
      if bend < 0 { shift = 0.5 * (fits[top - 1] - fits[top + 1]) / bend }
    }
    return SizeFit(
      slant: target, evenness: best, size: size(Double(top) + shift), alternatives: alternatives)
  }

  func readings(for fit: SizeFit) -> [[Double]] {
    analyze(at: fit.slant)
    return ([fit.size] + fit.alternatives).enumerated().flatMap { index, size -> [[Double]] in
      let match = waves.match(rings, size: size, handedness: handedness)
      let turns = index == 0 ? match.turns[...] : match.turns.prefix(2)
      return turns.compactMap { waves.softBits(match, near: $0) }
    }
  }
}
