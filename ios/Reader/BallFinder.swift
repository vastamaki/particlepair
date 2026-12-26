// port of src/read/ball.ts and src/read/picture.ts

import Foundation

struct GrayImage {
  let width: Int
  let height: Int
  let pixels: Storage<UInt8>

  func reduced(by scale: Int) -> GrayImage {
    if scale == 1 { return self }
    let reducedWidth = width / scale
    let reducedHeight = height / scale
    let output = Storage<UInt8>(repeating: 0, count: reducedWidth * reducedHeight)
    for y in 0..<reducedHeight {
      for x in 0..<reducedWidth {
        var sum = 0
        for row in 0..<scale {
          let start = (y * scale + row) * width + x * scale
          for column in 0..<scale { sum += Int(pixels[start + column]) }
        }
        output[y * reducedWidth + x] = UInt8(sum / (scale * scale))
      }
    }
    return GrayImage(width: reducedWidth, height: reducedHeight, pixels: output)
  }
}

struct Ball {
  var x: Double
  var y: Double
  var a: Double
  var b: Double
  var d: Double
  var sky: Double
}

struct FoundBall {
  let ball: Ball
  let image: GrayImage
  let scale: Int
}

enum BallFinder {
  private struct Candidate {
    let x: Double
    let y: Double
    let radius: Double
    let area: Double
  }

  private struct Region {
    var area = 0
    var minX: Int
    var maxX: Int
    var minY: Int
    var maxY: Int
  }

  private static let groundShare = 0.4
  private static let windowRadius = 1.3
  private static let skyInner = 1.42
  private static let skyOuter = 1.62
  private static let lightSpread = 0.545

  static func find(in image: GrayImage, near previous: FoundBall?) -> FoundBall? {
    if let previous {
      let near = previous.ball
      let reduced = image.reduced(by: previous.scale)
      if let ball = measure(reduced, from: near, rounds: 3),
        hypot(ball.x - near.x, ball.y - near.y) < 0.5 * near.a,
        abs(ball.a / near.a - 1) < 0.25
      {
        return FoundBall(ball: ball, image: reduced, scale: previous.scale)
      }
    }
    for candidate in candidates(in: image) {
      let scale = max(1, Int((candidate.radius / 100).rounded(.toNearestOrAwayFromZero)))
      let reduced = image.reduced(by: scale)
      let size = Double(scale)
      let guess = Ball(
        x: candidate.x / size, y: candidate.y / size,
        a: candidate.radius / size, b: 0, d: candidate.radius / size, sky: 0)
      if let ball = measure(reduced, from: guess, rounds: 6) {
        return FoundBall(ball: ball, image: reduced, scale: scale)
      }
    }
    return nil
  }

  private static func candidates(in image: GrayImage) -> [Candidate] {
    let longest = max(image.width, image.height)
    let scale = max(1, (longest + 159) / 160)
    let small = image.reduced(by: scale)
    let count = small.width * small.height
    var histogram = [Int](repeating: 0, count: 256)
    for index in 0..<count { histogram[Int(small.pixels[index])] += 1 }

    var bright = 255
    var above = 0
    while bright > 0 {
      above += histogram[bright]
      if Double(above) > Double(count) * 0.01 { break }
      bright -= 1
    }
    var ground = 0
    var below = 0
    while ground < 255 {
      below += histogram[ground]
      if Double(below) >= Double(count) * groundShare { break }
      ground += 1
    }

    var found: [Candidate] = []
    let step = Double(scale)
    for share in [0.5, 0.3, 0.18] {
      for cut in [Double(bright) * share, Double(ground) + Double(bright - ground) * share] {
        for region in regions(in: small, brighterThan: max(10, cut)) {
          let width = region.maxX - region.minX + 1
          let height = region.maxY - region.minY + 1
          let shorter = min(width, height)
          if shorter < 8 || Double(max(width, height)) / Double(shorter) > 1.9 { continue }
          if region.minX == 0 || region.minY == 0 || region.maxX == small.width - 1
            || region.maxY == small.height - 1
          {
            continue
          }
          if Double(region.area) / Double(width * height) < 0.45 { continue }
          let x = Double(region.minX + region.maxX + 1) / 2 * step
          let y = Double(region.minY + region.maxY + 1) / 2 * step
          let radius = Double(width + height) / 4 * step
          let known = found.contains {
            hypot($0.x - x, $0.y - y) < 0.3 * radius && abs($0.radius - radius) < 0.3 * radius
          }
          if known { continue }
          found.append(
            Candidate(x: x, y: y, radius: radius, area: Double(region.area) * step * step))
        }
      }
    }
    return Array(found.sorted { $0.area > $1.area }.prefix(5))
  }

  private static func regions(in image: GrayImage, brighterThan level: Double) -> [Region] {
    let width = image.width
    let height = image.height
    let labels = Storage<Int32>(repeating: 0, count: width * height)
    var parents: [Int32] = [0]

    func root(of label: Int32) -> Int32 {
      var top = label
      while parents[Int(top)] != top { top = parents[Int(top)] }
      var current = label
      while parents[Int(current)] != top {
        let next = parents[Int(current)]
        parents[Int(current)] = top
        current = next
      }
      return top
    }

    for y in 0..<height {
      for x in 0..<width {
        let index = y * width + x
        if Double(image.pixels[index]) <= level { continue }
        var label: Int32 = 0
        func join(_ other: Int32) {
          if other == 0 { return }
          if label == 0 {
            label = other
            return
          }
          let first = root(of: label)
          let second = root(of: other)
          if first != second { parents[Int(max(first, second))] = min(first, second) }
        }
        if x > 0 { join(labels[index - 1]) }
        if y > 0 {
          join(labels[index - width])
          if x > 0 { join(labels[index - width - 1]) }
          if x < width - 1 { join(labels[index - width + 1]) }
        }
        if label == 0 {
          label = Int32(parents.count)
          parents.append(label)
        }
        labels[index] = label
      }
    }

    var positions = [Int](repeating: -1, count: parents.count)
    var found: [Region] = []
    for y in 0..<height {
      for x in 0..<width {
        let label = labels[y * width + x]
        if label == 0 { continue }
        let top = Int(root(of: label))
        if positions[top] < 0 {
          positions[top] = found.count
          found.append(Region(minX: x, maxX: x, minY: y, maxY: y))
        }
        let position = positions[top]
        found[position].area += 1
        found[position].minX = min(found[position].minX, x)
        found[position].maxX = max(found[position].maxX, x)
        found[position].maxY = y
      }
    }
    return found
  }

  private static func measure(_ image: GrayImage, from guess: Ball, rounds: Int) -> Ball? {
    let width = image.width
    let height = image.height
    let pixels = image.pixels.base
    var ball = guess
    var histogram = [Int](repeating: 0, count: 256)
    for _ in 0..<rounds {
      let determinant = ball.a * ball.d - ball.b * ball.b
      guard determinant > 1 else { return nil }
      let ia = ball.d / determinant
      let ib = -ball.b / determinant
      let id = ball.a / determinant
      let extentX = hypot(ball.a, ball.b)
      let extentY = hypot(ball.b, ball.d)
      if ball.x - extentX < 1 || ball.y - extentY < 1 { return nil }
      if ball.x + extentX > Double(width - 1) || ball.y + extentY > Double(height - 1) {
        return nil
      }
      let minX = max(0, Int((ball.x - skyOuter * extentX).rounded(.down)))
      let maxX = min(width - 1, Int((ball.x + skyOuter * extentX).rounded(.up)))
      let minY = max(0, Int((ball.y - skyOuter * extentY).rounded(.down)))
      let maxY = min(height - 1, Int((ball.y + skyOuter * extentY).rounded(.up)))

      @inline(__always)
      func squaredRadius(_ dx: Double, _ dy: Double) -> Double {
        let u = ia * dx + ib * dy
        let v = ib * dx + id * dy
        return u * u + v * v
      }

      for index in 0..<256 { histogram[index] = 0 }
      var skyCount = 0
      for y in minY...maxY {
        let dy = Double(y) + 0.5 - ball.y
        for x in minX...maxX {
          let radius = squaredRadius(Double(x) + 0.5 - ball.x, dy)
          if radius >= skyInner * skyInner && radius < skyOuter * skyOuter {
            histogram[Int(pixels[y * width + x])] += 1
            skyCount += 1
          }
        }
      }
      if skyCount < 40 { return nil }
      var sky = 0
      var seen = 0
      while sky < 255 {
        seen += histogram[sky]
        if Double(seen) >= Double(skyCount) / 2 { break }
        sky += 1
      }

      var weight = 0.0
      var wx = 0.0
      var wy = 0.0
      var wxx = 0.0
      var wxy = 0.0
      var wyy = 0.0
      var inner = 0.0
      var innerCount = 0
      for y in minY...maxY {
        let dy = Double(y) + 0.5 - ball.y
        for x in minX...maxX {
          let dx = Double(x) + 0.5 - ball.x
          let radius = squaredRadius(dx, dy)
          if radius >= windowRadius * windowRadius { continue }
          let value = Double(Int(pixels[y * width + x]) - sky)
          weight += value
          wx += value * dx
          wy += value * dy
          wxx += value * dx * dx
          wxy += value * dx * dy
          wyy += value * dy * dy
          if radius < 0.49 {
            inner += value
            innerCount += 1
          }
        }
      }
      guard weight > 0, inner / Double(max(1, innerCount)) > 10 else { return nil }
      let mx = wx / weight
      let my = wy / weight
      let sxx = wxx / weight - mx * mx
      let sxy = wxy / weight - mx * my
      let syy = wyy / weight - my * my
      guard sxx > 0, syy > 0, sxx * syy - sxy * sxy > 0 else { return nil }
      let root = (sxx * syy - sxy * sxy).squareRoot()
      let trace = (sxx + syy + 2 * root).squareRoot()
      ball = Ball(
        x: ball.x + mx, y: ball.y + my,
        a: (sxx + root) / trace / lightSpread,
        b: sxy / trace / lightSpread,
        d: (syy + root) / trace / lightSpread,
        sky: Double(sky))
    }
    let mean = (ball.a + ball.d) / 2
    let difference = hypot((ball.a - ball.d) / 2, ball.b)
    if (mean - difference) / (mean + difference) < 0.5 || mean - difference < 12 { return nil }
    return ball
  }
}
