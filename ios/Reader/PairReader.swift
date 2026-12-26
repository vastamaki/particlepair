// port of src/read/reader.ts, keep the two in step: src/native/parity.test.ts compares them

import Foundation

enum ScanStatus: Equatable {
  case searching
  case reading(progress: Double)
  case found(identifier: [UInt8])
}

final class PairReader {
  private static let lostFrames = 20
  private static let astrayFrames = 24
  private static let minimumCorrelation = 0.775
  private static let maximumContradictions = 22
  private static let referenceLag = 10
  private static let halfLightRadius = 1.086
  private static let readableEvenness = 0.84
  private static let litSum = 2
  private static let restartingSums = 4
  private static let longSum = 3
  private static let readingOrder = [0, 1, 3, 5, 0, 2, 3, 4]
  private static let maximumAge = [45, 45, 45, 120]
  private static let startingAge = [0, 15, 30, 0]
  private static let settledFrames = 6
  private static let nearbySlants = 3
  private static let otherSlants = 10
  private static let readsPerFrame = 6
  private static let scoreFollow = 0.5
  private static let clippedLevel: UInt8 = 250
  private static let smearingMotion = 0.08

  private static let slantStep = 0.02
  private static let slants: [Slant] = {
    var net: [Slant] = []
    for q in -8...8 {
      for r in -8...8 {
        let slant = Slant(
          x: slantStep * (Double(q) + Double(r) / 2),
          y: slantStep * Double(r) * 0.75.squareRoot())
        if hypot(slant.x, slant.y) < 0.125 { net.append(slant) }
      }
    }
    return net.enumerated().sorted {
      let first = hypot($0.element.x, $0.element.y)
      let second = hypot($1.element.x, $1.element.y)
      return first == second ? $0.offset < $1.offset : first < second
    }.map(\.element)
  }()
  private static let neighbours: [[Int]] = slants.map { slant in
    slants.indices.filter {
      slants[$0] != slant
        && hypot(slant.x - slants[$0].x, slant.y - slants[$0].y) < 1.1 * slantStep
    }
  }

  private let sums: [FrameSum]
  private let flattener = BallFlattener()
  private let flat = FlatPicture.empty()
  private let lit = FlatPicture.empty()
  private var evenness = [Double](repeating: 0, count: 6)
  private var ages = PairReader.startingAge
  private var slantScores = [Double](repeating: 0, count: PairReader.slants.count)
  private var likeliest = 0
  private var nextSlant = 1
  private var heldFrames = 0
  private var kept: [(flat: Storage<Float>, time: Double, worth: Double)] = []
  private var laidSlant = 0
  private(set) var frames = 0
  private var framesWithoutBall = 0
  private var previous: FoundBall?
  private var status = ScanStatus.searching

  var ballRadius: Double? {
    previous.map { ($0.ball.a + $0.ball.d) / 2 * Double($0.scale) }
  }

  init(spin: Double = WaveLayout.spin) {
    let waves = WaveReader()
    let lag = Self.referenceLag
    sums = [
      FrameSum(memory: 0.985, spin: spin, lag: lag, waves: waves),
      FrameSum(memory: 0.985, spin: spin, lag: lag, waves: waves),
      FrameSum(memory: 0.985, spin: spin, lag: lag, waves: waves),
      FrameSum(memory: 0.995, spin: spin, lag: lag, waves: waves),
      FrameSum(memory: 0.8, waves: waves),
      FrameSum(memory: 0.985, spin: -spin, lag: lag, waves: waves),
    ]
    startOver()
  }

  func reset() {
    startOver()
    frames = 0
    framesWithoutBall = 0
    previous = nil
    status = .searching
  }

  func read(_ image: GrayImage, time: Double) -> ScanStatus {
    if case .found = status { return status }
    status = look(at: image, time: time)
    return status
  }

  private func startOver() {
    slantScores = slantScores.map { _ in 0 }
    likeliest = 0
    nextSlant = 1
    heldFrames = 0
    kept.removeAll()
    laidSlant = 0
    sums.forEach { $0.clear(slant: Self.slants[0]) }
    evenness = evenness.map { _ in 0 }
    ages = Self.startingAge
  }

  private func lay(_ found: FoundBall, sky: Double, into output: Storage<Float>) -> Bool {
    var ball = found.ball
    ball.sky = sky
    guard flattener.flatten(found.image, ball, into: output) else { return false }
    if let rim = BallRim(of: output) {
      let scale = rim.radius / Self.halfLightRadius
      if abs(scale - 1) < 0.2 && hypot(rim.x, rim.y) < 0.15 {
        let refined = Ball(
          x: ball.x + ball.a * rim.x + ball.b * rim.y,
          y: ball.y + ball.b * rim.x + ball.d * rim.y,
          a: ball.a * scale, b: ball.b * scale, d: ball.d * scale, sky: sky)
        _ = flattener.flatten(found.image, refined, into: output)
      }
    }
    return true
  }

  private func worth(of found: FoundBall, motion: Double) -> Double {
    let ball = found.ball
    let image = found.image
    let reach = 0.7 * min(ball.a, ball.d)
    var clipped = 0
    var count = 0
    var y = max(0, Int((ball.y - reach).rounded(.up)))
    while y < image.height && Double(y) < ball.y + reach {
      var x = max(0, Int((ball.x - reach).rounded(.up)))
      while x < image.width && Double(x) < ball.x + reach {
        if image.pixels[y * image.width + x] >= Self.clippedLevel { clipped += 1 }
        count += 1
        x += 1
      }
      y += 1
    }
    let lost = 2 * Double(clipped) / Double(max(1, count))
    let smear = motion / Self.smearingMotion
    return max(0.03, (1 - lost) / (1 + smear * smear))
  }

  private func bestFits(of sum: FrameSum) -> [SizeFit] {
    var trying = [likeliest]
    func include(_ index: Int) {
      if !trying.contains(index) { trying.append(index) }
    }
    let near = Self.neighbours[likeliest]
    for offset in 0..<Self.nearbySlants {
      include(near[(frames * Self.nearbySlants + offset) % near.count])
    }
    for _ in 0..<Self.otherSlants {
      include(nextSlant)
      nextSlant = (nextSlant + 1) % Self.slants.count
    }
    let tried = trying.compactMap { index in
      sum.fit(at: Self.slants[index]).map { (index: index, fit: $0) }
    }.sorted { $0.fit.evenness > $1.fit.evenness }
    guard !tried.isEmpty else { return [] }
    let usual = tried[tried.count >> 1].fit.evenness
    for (index, fit) in tried {
      slantScores[index] += Self.scoreFollow * (fit.evenness - usual - slantScores[index])
    }
    let best = slantScores.firstIndex(of: slantScores.max()!)!
    heldFrames = best == likeliest ? heldFrames + 1 : 0
    likeliest = best
    return tried.map(\.fit)
  }

  private func look(at image: GrayImage, time: Double) -> ScanStatus {
    let before = previous
    guard let found = BallFinder.find(in: image, near: before) else {
      previous = nil
      framesWithoutBall += 1
      if framesWithoutBall > Self.lostFrames { startOver() }
      return .searching
    }
    previous = found
    framesWithoutBall = 0
    var motion = 0.0
    if let before {
      let scale = Double(found.scale)
      let oldScale = Double(before.scale)
      let oldRadius = before.ball.a * oldScale
      let moved = hypot(
        found.ball.x * scale - before.ball.x * oldScale,
        found.ball.y * scale - before.ball.y * oldScale)
      if abs(found.ball.a * scale / oldRadius - 1) > 0.12 || moved > 0.35 * oldRadius {
        startOver()
      }
      motion = moved / oldRadius
    }
    frames += 1
    guard lay(found, sky: found.ball.sky, into: flat) else { return .searching }
    _ = lay(found, sky: 0, into: lit)

    for index in 0..<Self.restartingSums {
      ages[index] += 1
      if ages[index] <= Self.maximumAge[index] { continue }
      sums[index].clear(slant: Self.slants[likeliest])
      evenness[index] = 0
      ages[index] = 1
      if index == Self.longSum {
        kept.removeAll()
        laidSlant = likeliest
      }
    }
    let worth = worth(of: found, motion: motion)
    if laidSlant != likeliest && heldFrames >= Self.settledFrames {
      laidSlant = likeliest
      sums[Self.longSum].clear(slant: Self.slants[laidSlant])
      for frame in kept {
        sums[Self.longSum].add(frame.flat, time: frame.time, worth: frame.worth)
      }
    }
    kept.append((flat.copy(), time, worth))
    for (index, sum) in sums.enumerated() {
      let picture = index == Self.litSum ? lit : flat
      sum.add(picture, time: time, worth: worth)
      if sum.locked && sum.astray > Self.astrayFrames {
        sum.clear(slant: Self.slants[likeliest])
        sum.add(picture, time: time, worth: worth)
      }
    }

    let selected = Self.readingOrder[(frames - 1) % Self.readingOrder.count]
    let fits = bestFits(of: sums[selected])
    evenness[selected] = fits.first?.evenness ?? 0
    for fit in fits.prefix(Self.readsPerFrame) {
      if fit.evenness < Self.readableEvenness { break }
      for bits in sums[selected].readings(for: fit) {
        for candidate in [bits, WaveReader.halfTurn(bits)] {
          let nearest = NearestIdentifier(softBits: candidate)
          if nearest.correlation >= Self.minimumCorrelation
            && nearest.contradictedBits <= Self.maximumContradictions
          {
            return .found(identifier: nearest.identifier)
          }
        }
      }
    }
    return .reading(progress: min(0.99, max(0, (evenness.max()! - 0.82) / 0.12)))
  }
}
