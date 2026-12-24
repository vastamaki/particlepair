// port of the pacing in src/render/index.ts

struct FramePacer {
  private static let levels = [1, 0.7, 0.5, 0.35, 0.25]
  private static let settlingFrames = 30
  private static let measuredFrames = 90

  private(set) var quality: Double
  private(set) var framesPerSecond = 0.0
  private var level: Int
  private var gaps: [Double] = []
  private var before: (median: Double, level: Int)?
  private var locked: Bool
  private var settle = FramePacer.settlingFrames

  // nil quality draws fewer sparks when frames run long
  init(quality: Double?) {
    self.quality = quality.map { min(1, max(0.05, $0)) } ?? 1
    level = Self.levels.firstIndex(of: self.quality) ?? 0
    locked = quality != nil
  }

  mutating func restart() {
    settle = Self.settlingFrames
    gaps.removeAll(keepingCapacity: true)
  }

  // true when the quality changed
  mutating func add(gap: Double, pause: Double) -> Bool {
    framesPerSecond = framesPerSecond > 0 ? framesPerSecond * 0.95 + 0.05 / gap : 1 / gap
    if settle > 0 {
      settle -= 1
      return false
    }
    gaps.append(gap)
    if gaps.count < Self.measuredFrames { return false }
    let sorted = gaps.sorted()
    let median = sorted[45]
    // quick end of the gaps is the screen's own pace
    let late = Double(gaps.filter { $0 > sorted[9] * 1.6 }.count) / Double(gaps.count)
    gaps.removeAll(keepingCapacity: true)
    if locked { return false }
    if let before, level > before.level {
      // fewer sparks didn't help, go back and stop adapting
      if median > before.median * 0.85 && late < 0.2 {
        locked = true
        change(to: before.level)
        return true
      }
      self.before = nil
    }
    if (median > max(0.022, pause * 1.35) || late > 0.2) && level < Self.levels.count - 1 {
      before = (median, level)
      change(to: level + 1)
      return true
    }
    return false
  }

  private mutating func change(to index: Int) {
    level = index
    quality = Self.levels[index]
    restart()
  }
}
